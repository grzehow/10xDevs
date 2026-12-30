import assert from "node:assert/strict";
import { describe, mock, test } from "node:test";
import { resolveSession, type SessionSource } from "./session.ts";

interface StubUser {
  id: string;
  email: string;
  app_metadata: { role?: unknown };
}

type Result = Awaited<ReturnType<SessionSource<StubUser>["auth"]["getUser"]>>;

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

const userWith = (appMetadata: StubUser["app_metadata"]): StubUser => ({
  id: "user-1",
  email: "operator@example.com",
  app_metadata: appMetadata,
});

const client = (result: Result): SessionSource<StubUser> => ({ auth: { getUser: () => Promise.resolve(result) } });

/** Run `fn` with console.error / console.warn captured; returns its result and the single-argument calls. */
const capture = async <T>(fn: () => Promise<T>) => {
  const error = mock.method(console, "error", () => undefined);
  const warn = mock.method(console, "warn", () => undefined);
  try {
    const value = await fn();
    return {
      value,
      errors: error.mock.calls.map((call) => call.arguments),
      warns: warn.mock.calls.map((call) => call.arguments),
    };
  } finally {
    error.mock.restore();
    warn.mock.restore();
  }
};

void describe("resolveSession", () => {
  void test("returns ok with the user and role for an operator, and logs nothing", async () => {
    const user = userWith({ role: "operator" });
    const { value, errors, warns } = await capture(() => resolveSession(client({ data: { user }, error: null })));
    assert.deepEqual(value, { status: "ok", user, role: "operator" });
    assert.deepEqual([errors, warns], [[], []]);
  });

  void test("returns ok for an admin", async () => {
    const user = userWith({ role: "admin" });
    const { value } = await capture(() => resolveSession(client({ data: { user }, error: null })));
    assert.deepEqual(value, { status: "ok", user, role: "admin" });
  });

  void test("treats a missing session as anonymous without logging", async () => {
    const error = new FakeAuthError("Auth session missing!", "AuthSessionMissingError", 400);
    const { value, errors, warns } = await capture(() => resolveSession(client({ data: { user: null }, error })));
    assert.deepEqual(value, { status: "anonymous" });
    assert.deepEqual([errors, warns], [[], []]);
  });

  void test("treats a stale or invalid token (4xx) as anonymous without logging", async () => {
    const error = new FakeAuthError("invalid JWT", "AuthApiError", 401, "bad_jwt");
    const { value, errors, warns } = await capture(() => resolveSession(client({ data: { user: null }, error })));
    assert.deepEqual(value, { status: "anonymous" });
    assert.deepEqual([errors, warns], [[], []]);
  });

  void test("treats the edges of the 4xx range (400, 499) as a signed-out visitor without logging", async () => {
    for (const status of [400, 499]) {
      const error = new FakeAuthError("rejected", "AuthApiError", status);
      const { value, errors, warns } = await capture(() => resolveSession(client({ data: { user: null }, error })));
      assert.deepEqual(value, { status: "anonymous" });
      assert.deepEqual([errors, warns], [[], []]);
    }
  });

  void test("warns on a 429 or 408 instead of treating it as a signed-out visitor", async () => {
    for (const status of [429, 408]) {
      const error = new FakeAuthError("slow down", "AuthApiError", status);
      const { value, errors, warns } = await capture(() => resolveSession(client({ data: { user: null }, error })));
      assert.deepEqual(value, { status: "anonymous" });
      assert.deepEqual(errors, []);
      assert.equal(warns.length, 1);
      assert.equal((warns[0]?.[0] as { event: string }).event, "auth.unexpected_error");
    }
  });

  void test("treats a 500 as unavailable, not as a client error", async () => {
    const error = new FakeAuthError("boom", "AuthApiError", 500);
    const { value } = await capture(() => resolveSession(client({ data: { user: null }, error })));
    assert.deepEqual(value, { status: "unavailable" });
  });

  void test("treats no user and no error as anonymous without logging", async () => {
    const { value, errors, warns } = await capture(() => resolveSession(client({ data: { user: null }, error: null })));
    assert.deepEqual(value, { status: "anonymous" });
    assert.deepEqual([errors, warns], [[], []]);
  });

  void test("reports an unreachable auth server as unavailable and logs auth.unavailable", async () => {
    const error = new FakeAuthError("fetch failed", "AuthRetryableFetchError", 0);
    const { value, errors, warns } = await capture(() => resolveSession(client({ data: { user: null }, error })));
    assert.deepEqual(value, { status: "unavailable" });
    assert.deepEqual(errors, [
      [
        {
          event: "auth.unavailable",
          error: { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" },
        },
      ],
    ]);
    assert.deepEqual(warns, []);
  });

  void test("reports a 5xx auth response as unavailable", async () => {
    const error = new FakeAuthError("upstream", "AuthApiError", 503);
    const { value, errors } = await capture(() => resolveSession(client({ data: { user: null }, error })));
    assert.deepEqual(value, { status: "unavailable" });
    assert.equal(errors.length, 1);
  });

  void test("rejects a user whose role is not operator or admin and logs the role value, not the email", async () => {
    const user = userWith({ role: "guest" });
    const { value, errors, warns } = await capture(() => resolveSession(client({ data: { user }, error: null })));
    assert.deepEqual(value, { status: "role-rejected" });
    assert.deepEqual(errors, []);
    assert.deepEqual(warns, [[{ event: "auth.role_rejected", userId: "user-1", reason: "guest" }]]);
    assert.ok(!JSON.stringify(warns).includes("operator@example.com"));
  });

  void test("ignores a role in user_metadata, which a user can write for themselves", async () => {
    const user = { ...userWith({ role: "operator" }), user_metadata: { role: "admin" } };
    const { value } = await capture(() => resolveSession(client({ data: { user }, error: null })));
    assert.equal(value.status === "ok" && value.role, "operator");

    const roleless = { ...userWith({}), user_metadata: { role: "admin" } };
    const rejected = await capture(() => resolveSession(client({ data: { user: roleless }, error: null })));
    assert.deepEqual(rejected.value, { status: "role-rejected" });
  });

  void test("logs the type of a missing role", async () => {
    const user = userWith({});
    const { value, warns } = await capture(() => resolveSession(client({ data: { user }, error: null })));
    assert.deepEqual(value, { status: "role-rejected" });
    assert.deepEqual(warns, [[{ event: "auth.role_rejected", userId: "user-1", reason: "undefined" }]]);
  });

  void test("logs the type, not the value, of a role that is not a short string", async () => {
    const long = await capture(() =>
      resolveSession(client({ data: { user: userWith({ role: "x".repeat(200) }) }, error: null })),
    );
    assert.deepEqual(long.warns, [[{ event: "auth.role_rejected", userId: "user-1", reason: "string" }]]);

    const object = await capture(() =>
      resolveSession(client({ data: { user: userWith({ role: { secret: "value" } }) }, error: null })),
    );
    assert.deepEqual(object.warns, [[{ event: "auth.role_rejected", userId: "user-1", reason: "object" }]]);
  });

  void test("fails closed as anonymous and warns on an unrecognised error", async () => {
    const error = new FakeAuthError("odd", "AuthUnknownError");
    const { value, errors, warns } = await capture(() => resolveSession(client({ data: { user: null }, error })));
    assert.deepEqual(value, { status: "anonymous" });
    assert.deepEqual(errors, []);
    assert.equal(warns.length, 1);
    assert.equal((warns[0]?.[0] as { event: string }).event, "auth.unexpected_error");
  });

  void test("does not catch an exception thrown by getUser", async () => {
    const source: SessionSource<StubUser> = {
      auth: { getUser: () => Promise.reject(new Error("boom")) },
    };
    await capture(async () => {
      await assert.rejects(resolveSession(source), { message: "boom" });
    });
  });
});
