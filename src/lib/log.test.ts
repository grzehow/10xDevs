import assert from "node:assert/strict";
import { describe, mock, test } from "node:test";
import { describeError, logError, logWarn } from "./log.ts";

const postgresError = {
  message: 'new row for relation "x" violates row-level security',
  details: "d",
  hint: "",
  code: "42501",
};
const networkPostgrestError = { message: "TypeError: fetch failed", details: "stack", hint: "", code: "" };

class FakeAuthError extends Error {
  status: number | undefined;
  code: string | undefined;
  constructor(message: string, name: string, status?: number, code?: string) {
    super(message);
    this.name = name;
    this.status = status;
    this.code = code;
  }
}

/** Run `fn` with console.error / console.warn captured; returns the single-argument calls. */
const capture = (fn: () => void) => {
  const error = mock.method(console, "error", () => undefined);
  const warn = mock.method(console, "warn", () => undefined);
  try {
    fn();
    return {
      errors: error.mock.calls.map((call) => call.arguments),
      warns: warn.mock.calls.map((call) => call.arguments),
    };
  } finally {
    error.mock.restore();
    warn.mock.restore();
  }
};

void describe("describeError", () => {
  void test("omits the message of a coded Postgres error", () => {
    assert.deepEqual(describeError(postgresError), { name: "PostgrestError", code: "42501" });
  });

  void test("keeps the message of a network Postgrest error", () => {
    assert.deepEqual(describeError(networkPostgrestError), {
      name: "PostgrestError",
      message: "TypeError: fetch failed",
    });
  });

  void test("treats a bare { message } gateway error as a code-less Postgrest error", () => {
    assert.deepEqual(describeError({ message: "Bad Gateway" }), { name: "PostgrestError", message: "Bad Gateway" });
  });

  void test("cuts a long logged message to 200 characters", () => {
    const message = describeError({ message: `<html>${"x".repeat(1000)}</html>` }).message ?? "";
    assert.equal(message.length, 200);
    assert.ok(message.startsWith("<html>xxx"));
  });

  void test("describes an auth error by name, status and code", () => {
    const error = new FakeAuthError("Invalid login credentials for a@b.c", "AuthApiError", 400, "invalid_credentials");
    assert.deepEqual(describeError(error), { name: "AuthApiError", status: 400, code: "invalid_credentials" });
  });

  void test("keeps the message of a code-less auth network error but not its stack", () => {
    const error = new FakeAuthError("fetch failed", "AuthRetryableFetchError", 0);
    assert.deepEqual(describeError(error), { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" });
  });

  void test("keeps name, message and stack of a thrown Error", () => {
    const error = new TypeError("boom");
    assert.deepEqual(describeError(error), { name: "TypeError", message: "boom", stack: error.stack });
  });

  void test("reduces anything else to its type", () => {
    assert.deepEqual(describeError("secret text"), { name: "string" });
    assert.deepEqual(describeError(42), { name: "number" });
    assert.deepEqual(describeError(null), { name: "object" });
    assert.deepEqual(describeError({ foo: "bar" }), { name: "object" });
  });
});

void describe("logError / logWarn", () => {
  void test("writes one plain object to console.error with only whitelisted fields", () => {
    const fields = { route: "/dashboard", rows: 3, extra: "a@b.c" };
    const { errors, warns } = capture(() => {
      logError("weights.load_failed", fields, postgresError);
    });
    assert.equal(warns.length, 0);
    assert.deepEqual(errors, [
      [
        {
          event: "weights.load_failed",
          route: "/dashboard",
          rows: 3,
          error: { name: "PostgrestError", code: "42501" },
        },
      ],
    ]);
  });

  void test("omits undefined fields and the error key when there is no cause", () => {
    const { errors } = capture(() => {
      logError("supabase.client_unavailable", { reason: "missing both", role: undefined });
    });
    assert.deepEqual(errors, [[{ event: "supabase.client_unavailable", reason: "missing both" }]]);
  });

  void test("includes the message for a network error", () => {
    const { errors } = capture(() => {
      logError("weights.load_failed", { route: "/admin/weights" }, networkPostgrestError);
    });
    assert.deepEqual(errors, [
      [
        {
          event: "weights.load_failed",
          route: "/admin/weights",
          error: { name: "PostgrestError", message: "TypeError: fetch failed" },
        },
      ],
    ]);
  });

  void test("keeps the stack of a thrown Error", () => {
    const cause = new Error("loader down");
    const { errors } = capture(() => {
      logError("upload.weights_load_threw", {}, cause);
    });
    assert.deepEqual(errors, [
      [{ event: "upload.weights_load_threw", error: { name: "Error", message: "loader down", stack: cause.stack } }],
    ]);
  });

  void test("logWarn writes to console.warn", () => {
    const { errors, warns } = capture(() => {
      logWarn("auth.role_rejected", { userId: "u1", reason: "string" });
    });
    assert.equal(errors.length, 0);
    assert.deepEqual(warns, [[{ event: "auth.role_rejected", userId: "u1", reason: "string" }]]);
  });
});
