import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { serviceUnavailableResponse, UNAVAILABLE_MESSAGE } from "./service-unavailable.ts";

void describe("serviceUnavailableResponse", () => {
  void test("is a 503 that is not cached and tells clients when to retry", () => {
    const response = serviceUnavailableResponse();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Content-Type"), "text/html; charset=utf-8");
    assert.equal(response.headers.get("Retry-After"), "30");
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  });

  void test("carries the Polish message in a self-contained page", async () => {
    const body = await serviceUnavailableResponse().text();
    assert.equal(UNAVAILABLE_MESSAGE, "Usługa logowania jest chwilowo niedostępna. Spróbuj ponownie za chwilę.");
    assert.ok(body.includes(UNAVAILABLE_MESSAGE));
    assert.ok(body.includes('lang="pl"'));
  });
});
