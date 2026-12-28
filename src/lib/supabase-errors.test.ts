import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isClientError, isSessionMissing, isUnavailable } from "./supabase-errors.ts";

const authError = (name: string, status: number | undefined, code?: string) => ({
  name,
  status,
  code,
  message: "irrelevant",
});

void describe("isUnavailable", () => {
  void test("AuthRetryableFetchError with status 0", () => {
    assert.equal(isUnavailable(authError("AuthRetryableFetchError", 0)), true);
  });

  void test("AuthRetryableFetchError regardless of status", () => {
    assert.equal(isUnavailable(authError("AuthRetryableFetchError", undefined)), true);
  });

  void test("a 503 auth error", () => {
    assert.equal(isUnavailable(authError("AuthApiError", 503)), true);
  });

  void test("a 500 auth error", () => {
    assert.equal(isUnavailable(authError("AuthInvalidTokenResponseError", 500)), true);
  });

  void test("AuthSessionMissingError is not unavailable", () => {
    assert.equal(isUnavailable(authError("AuthSessionMissingError", 400)), false);
  });

  void test("AuthApiError 401 and 400 are not unavailable", () => {
    assert.equal(isUnavailable(authError("AuthApiError", 401, "bad_jwt")), false);
    assert.equal(isUnavailable(authError("AuthApiError", 400, "invalid_credentials")), false);
  });

  void test("a Postgres error with code 42501 is not unavailable", () => {
    assert.equal(isUnavailable({ message: "permission denied", details: "", hint: "", code: "42501" }), false);
  });

  void test("a network Postgrest error is unavailable", () => {
    for (const message of ["TypeError: fetch failed", "FetchError: boom", "AbortError: aborted"]) {
      assert.equal(isUnavailable({ message, details: "", hint: "", code: "" }), true);
    }
  });

  void test("a code-less error with an unrelated message is not unavailable", () => {
    assert.equal(isUnavailable({ message: "something else", details: "", hint: "", code: "" }), false);
  });

  void test("null, undefined and primitives", () => {
    assert.equal(isUnavailable(null), false);
    assert.equal(isUnavailable(undefined), false);
    assert.equal(isUnavailable("TypeError: fetch failed"), false);
    assert.equal(isUnavailable(503), false);
  });
});

void describe("isClientError", () => {
  void test("is true across the 4xx range, edges included", () => {
    for (const status of [400, 401, 403, 422, 499]) assert.equal(isClientError({ status }), true);
  });

  void test("is false for a timeout or a rate limit", () => {
    assert.equal(isClientError({ status: 408 }), false);
    assert.equal(isClientError({ status: 429 }), false);
  });

  void test("is false outside 4xx and for values that are not error objects", () => {
    for (const status of [0, 200, 399, 500, 503]) assert.equal(isClientError({ status }), false);
    assert.equal(isClientError({ status: "401" }), false);
    assert.equal(isClientError({}), false);
    assert.equal(isClientError(null), false);
    assert.equal(isClientError(undefined), false);
    assert.equal(isClientError(401), false);
  });
});

void describe("isSessionMissing", () => {
  void test("true for AuthSessionMissingError", () => {
    assert.equal(isSessionMissing(authError("AuthSessionMissingError", 400)), true);
  });

  void test("false for other errors", () => {
    assert.equal(isSessionMissing(authError("AuthApiError", 401)), false);
    assert.equal(isSessionMissing(authError("AuthRetryableFetchError", 0)), false);
  });

  void test("false for null, undefined and primitives", () => {
    assert.equal(isSessionMissing(null), false);
    assert.equal(isSessionMissing(undefined), false);
    assert.equal(isSessionMissing("AuthSessionMissingError"), false);
  });
});
