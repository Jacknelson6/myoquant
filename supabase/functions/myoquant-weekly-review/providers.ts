import type { ChatResponse, CreateMessage } from "../../../src/lib/review/generate.ts";
import { createChatCompletionsCaller, createOpenRouterCaller, modelsFromEnv, OpenRouterError } from "./openrouter.ts";

/**
 * Which AI service writes the weekly review. Self-hosters paste one key into
 * supabase/functions/.env; the first key present wins, in this order, unless
 * AI_PROVIDER names one. AI_MODEL overrides the model for the chosen service.
 *
 * generateReview() builds an OpenRouter-style request; the callers below translate it.
 */
export type ProviderName = "openrouter" | "anthropic" | "openai" | "gemini";

export const KEY_VARS: Record<ProviderName, string> = {
  openrouter: "OPENROUTER_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  gemini: "GEMINI_API_KEY",
};

/** Cheap, fast defaults per service. Override with AI_MODEL. */
export const DEFAULT_MODELS: Record<Exclude<ProviderName, "openrouter">, string> = {
  anthropic: "claude-haiku-5-5",
  openai: "gpt-5-mini",
  gemini: "gemini-2.5-flash",
};

export const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
export const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

export interface ProviderChoice { name: ProviderName; apiKey: string; model: string; models: string[] }

const ORDER: ProviderName[] = ["openrouter", "anthropic", "openai", "gemini"];

export function chooseProvider(env: Record<string, string | undefined>, openRouterDefault: string): ProviderChoice | null {
  const key = (name: ProviderName) => env[KEY_VARS[name]]?.trim() || "";
  const forced = env.AI_PROVIDER?.trim().toLowerCase() as ProviderName | undefined;
  const name = forced && ORDER.includes(forced) ? (key(forced) ? forced : undefined) : ORDER.find((n) => key(n));
  if (!name) return null;
  const override = env.AI_MODEL?.trim();
  if (name === "openrouter") {
    const models = override ? [override] : modelsFromEnv(env, openRouterDefault);
    return { name, apiKey: key(name), model: models[0], models };
  }
  const model = override || DEFAULT_MODELS[name];
  return { name, apiKey: key(name), model, models: [model] };
}

/** `const` becomes a one-value `enum`: same meaning, and every service's JSON-schema support accepts it. */
export function portableSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(portableSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "const") out.enum = [v];
    else out[k] = portableSchema(v);
  }
  return out;
}

type ChatMessage = { role: string; content: string };
type Format = { json_schema?: { name?: string; schema?: unknown } };
const parts = (body: Record<string, unknown>) => {
  const messages = (body.messages ?? []) as ChatMessage[];
  const format = (body.response_format ?? {}) as Format;
  return {
    system: messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n"),
    user: messages.filter((m) => m.role !== "system"),
    schemaName: format.json_schema?.name ?? "output",
    schema: portableSchema(format.json_schema?.schema ?? {}),
  };
};

/** OpenAI: strict JSON schema (reasoning models spend part of the token budget thinking, hence the larger cap). */
export function createOpenAICaller(apiKey: string, model: string, fetchImpl?: typeof fetch): CreateMessage {
  const call = createChatCompletionsCaller({ apiKey, url: OPENAI_URL, label: "OpenAI", fetch: fetchImpl });
  return (body) => {
    const { system, user, schemaName, schema } = parts(body);
    return call({
      model,
      messages: [{ role: "system", content: system }, ...user],
      response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
      max_completion_tokens: 16000,
    });
  };
}

/** Gemini's OpenAI-compatible endpoint: plain JSON mode with the schema in the instructions; the app validates the result. */
export function createGeminiCaller(apiKey: string, model: string, fetchImpl?: typeof fetch): CreateMessage {
  const call = createChatCompletionsCaller({ apiKey, url: GEMINI_URL, label: "Gemini", fetch: fetchImpl });
  return (body) => {
    const { system, user, schema } = parts(body);
    const instructions = `${system}\n\nReply with one JSON object only, matching this JSON schema:\n${JSON.stringify(schema)}`;
    return call({
      model,
      messages: [{ role: "system", content: instructions }, ...user],
      response_format: { type: "json_object" },
      max_tokens: 8000,
    });
  };
}

/** The slice of the Anthropic SDK client this caller uses (the real client is passed in from index.ts). */
export interface AnthropicMessagesClient {
  messages: {
    create(body: Record<string, unknown>): Promise<{ model?: string; stop_reason?: string | null; content: { type: string; text?: string }[] }>;
  };
}

/** Anthropic Messages API through the official SDK: structured output via output_config.format, low effort. */
export function createAnthropicCaller(
  client: AnthropicMessagesClient, model: string,
  errors: { isRateLimit: (e: unknown) => boolean; status: (e: unknown) => number },
  log: (...args: unknown[]) => void = console.error,
): CreateMessage {
  return async (body): Promise<ChatResponse> => {
    const { system, user, schema } = parts(body);
    let res: Awaited<ReturnType<AnthropicMessagesClient["messages"]["create"]>>;
    try {
      res = await client.messages.create({
        model,
        max_tokens: 16000,
        system,
        messages: user.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content })),
        output_config: { effort: "low", format: { type: "json_schema", schema } },
      });
    } catch (e) {
      const status = errors.status(e);
      log("Anthropic error", status);
      throw new OpenRouterError(errors.isRateLimit(e) ? "review_rate_limited" : "review_unavailable", status);
    }
    const text = res.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    const finish = res.stop_reason === "max_tokens" ? "length" : "stop";
    return { model: res.model, choices: [{ message: { content: text }, finish_reason: finish, native_finish_reason: res.stop_reason ?? null }] };
  };
}

/** Used when no key is set: the review is simply unavailable, the rest of the app is unaffected. */
export function unavailableCaller(log: (...args: unknown[]) => void = console.error): CreateMessage {
  return async () => {
    log("No AI key set: add one of OPENROUTER_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY or GEMINI_API_KEY");
    throw new OpenRouterError("review_unavailable", 0);
  };
}

export { createOpenRouterCaller };
