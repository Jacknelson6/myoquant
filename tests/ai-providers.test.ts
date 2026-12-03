import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chooseProvider, createAnthropicCaller, createGeminiCaller, createOpenAICaller, GEMINI_URL, OPENAI_URL, portableSchema, unavailableCaller,
} from "../supabase/functions/myoquant-weekly-review/providers.ts";
import { generateReview, REVIEW_MODEL } from "../src/lib/review/generate.ts";
import { OpenRouterError } from "../supabase/functions/myoquant-weekly-review/openrouter.ts";

const review = JSON.stringify({ summary: "Solid week.\n- Chest: on target.", proposals: [] });
const input = { week: 1 } as unknown as Parameters<typeof generateReview>[1];

test("the first key present picks the service, in a fixed order", () => {
  assert.equal(chooseProvider({}, REVIEW_MODEL), null);
  assert.equal(chooseProvider({ OPENROUTER_API_KEY: "  " }, REVIEW_MODEL), null, "blank keys count as unset");
  assert.equal(chooseProvider({ GEMINI_API_KEY: "g", OPENAI_API_KEY: "o" }, REVIEW_MODEL)?.name, "openai");
  assert.equal(chooseProvider({ GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a" }, REVIEW_MODEL)?.name, "anthropic");
  assert.equal(chooseProvider({ OPENROUTER_API_KEY: "r", ANTHROPIC_API_KEY: "a" }, REVIEW_MODEL)?.name, "openrouter");
});

test("AI_PROVIDER forces a service only when its key exists; AI_MODEL overrides the model", () => {
  const env = { OPENROUTER_API_KEY: "r", GEMINI_API_KEY: "g" };
  assert.equal(chooseProvider({ ...env, AI_PROVIDER: "Gemini" }, REVIEW_MODEL)?.name, "gemini");
  assert.equal(chooseProvider({ ...env, AI_PROVIDER: "openai" }, REVIEW_MODEL), null);
  assert.deepEqual(chooseProvider({ ANTHROPIC_API_KEY: "a" }, REVIEW_MODEL), { name: "anthropic", apiKey: "a", model: "claude-haiku-5-5", models: ["claude-haiku-5-5"] });
  assert.equal(chooseProvider({ OPENAI_API_KEY: "o", AI_MODEL: "my-model" }, REVIEW_MODEL)?.model, "my-model");
  assert.deepEqual(chooseProvider({ OPENROUTER_API_KEY: "r" }, REVIEW_MODEL)?.models, [REVIEW_MODEL]);
  assert.deepEqual(chooseProvider({ OPENROUTER_API_KEY: "r", OPENROUTER_FALLBACK_MODEL: "f" }, REVIEW_MODEL)?.models, [REVIEW_MODEL, "f"]);
});

test("portableSchema turns const into a one-value enum everywhere", () => {
  assert.deepEqual(portableSchema({ anyOf: [{ properties: { type: { const: "x" } } }] }), { anyOf: [{ properties: { type: { enum: ["x"] } } }] });
});

const capture = () => {
  const seen: { url: string; body: Record<string, unknown>; auth: string | null }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), body: JSON.parse(String(init?.body)), auth: new Headers(init?.headers).get("authorization") });
    return new Response(JSON.stringify({ choices: [{ message: { content: review }, finish_reason: "stop" }] }));
  }) as typeof fetch;
  return { seen, fetchImpl };
};

test("OpenAI gets a strict JSON schema without OpenRouter-only fields", async () => {
  const { seen, fetchImpl } = capture();
  const out = await generateReview(createOpenAICaller("sk", "gpt-x", fetchImpl), input, ["ignored"]);
  assert.equal(out.summary, "Solid week.\n- Chest: on target.");
  const { url, body, auth } = seen[0];
  assert.equal(url, OPENAI_URL);
  assert.equal(auth, "Bearer sk");
  assert.equal(body.model, "gpt-x");
  for (const k of ["models", "provider", "reasoning"]) assert.ok(!(k in body), k);
  const format = body.response_format as { type: string; json_schema: { strict: boolean; schema: unknown } };
  assert.equal(format.type, "json_schema");
  assert.equal(format.json_schema.strict, true);
  assert.ok(!JSON.stringify(format.json_schema.schema).includes('"const"'));
});

test("Gemini gets JSON mode with the schema in the instructions", async () => {
  const { seen, fetchImpl } = capture();
  await generateReview(createGeminiCaller("gk", "gem", fetchImpl), input);
  const { url, body } = seen[0];
  assert.equal(url, GEMINI_URL);
  assert.deepEqual(body.response_format, { type: "json_object" });
  const messages = body.messages as { role: string; content: string }[];
  assert.equal(messages[0].role, "system");
  assert.match(messages[0].content, /matching this JSON schema/);
  assert.equal(messages[1].role, "user");
});

test("Anthropic: structured output request, text and stop reasons mapped back", async () => {
  let sent: Record<string, unknown> = {};
  const client = (stop: string, text = review) => ({ messages: { create: async (b: Record<string, unknown>) => { sent = b; return { model: "claude-haiku-5-5", stop_reason: stop, content: [{ type: "thinking" }, { type: "text", text }] }; } } });
  const errors = { isRateLimit: () => false, status: () => 0 };
  const out = await generateReview(createAnthropicCaller(client("end_turn"), "claude-haiku-5-5", errors), input);
  assert.equal(out.proposals.length, 0);
  assert.equal(sent.model, "claude-haiku-5-5");
  assert.match(String(sent.system), /You review one week/);
  assert.deepEqual((sent.messages as { role: string }[]).map((m) => m.role), ["user"]);
  assert.deepEqual((sent.output_config as { effort: string }).effort, "low");
  assert.equal((sent.output_config as { format: { type: string } }).format.type, "json_schema");
  await assert.rejects(generateReview(createAnthropicCaller(client("refusal", ""), "m", errors), input), /review_refused/);
  await assert.rejects(generateReview(createAnthropicCaller(client("max_tokens", "{"), "m", errors), input), /invalid_review/);
});

test("Anthropic errors become the review's public error codes", async () => {
  const failing = { messages: { create: async () => { throw new Error("boom"); } } };
  const log = () => {};
  await assert.rejects(createAnthropicCaller(failing, "m", { isRateLimit: () => true, status: () => 429 }, log)({}),
    (e: unknown) => e instanceof OpenRouterError && e.message === "review_rate_limited" && e.isRateLimit);
  await assert.rejects(createAnthropicCaller(failing, "m", { isRateLimit: () => false, status: () => 500 }, log)({}),
    (e: unknown) => e instanceof OpenRouterError && e.message === "review_unavailable" && !e.isRateLimit);
});

test("no key means the review is unavailable, not a crash", async () => {
  await assert.rejects(unavailableCaller(() => {})({}), /review_unavailable/);
});
