import assert from "node:assert/strict";
import { test } from "node:test";
import { safeRedirectPath } from "../src/lib/safe-redirect.ts";

const origin = "https://myoquant.com";

test("rejects off-origin and malformed redirects", () => {
  for (const raw of ["//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/.//evil.com", "/a/..//evil.com", "/%2e//evil.com", "javascript:alert(1)", "https://evil.com", "", null]) {
    assert.equal(safeRedirectPath(raw, origin), "/dashboard", String(raw));
  }
});

test("percent-encoded double slash stays on origin", () => {
  const out = safeRedirectPath("/%2F%2Fevil.com", origin);
  assert.equal(new URL(out, origin).origin, origin);
});

test("allows same-origin paths unchanged", () => {
  assert.equal(safeRedirectPath("/oauth/consent?authorization_id=abc", origin), "/oauth/consent?authorization_id=abc");
});
