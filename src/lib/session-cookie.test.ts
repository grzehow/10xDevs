import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sessionCookieOptions } from "./session-cookie.ts";

const DEFAULTS = { path: "/", sameSite: "lax" as const, httpOnly: false, maxAge: 400 * 24 * 60 * 60 };

void describe("sessionCookieOptions", () => {
  void it("hides the cookie from scripts and shortens its life to 12 hours", () => {
    assert.deepEqual(sessionCookieOptions(DEFAULTS, true), {
      path: "/",
      sameSite: "lax",
      httpOnly: true,
      secure: true,
      maxAge: 43_200,
    });
  });

  void it("keeps a removal a removal", () => {
    assert.equal(sessionCookieOptions({ ...DEFAULTS, maxAge: 0 }, true).maxAge, 0);
  });

  void it("leaves Secure off outside production, where the app runs over http", () => {
    assert.equal(sessionCookieOptions(DEFAULTS, false).secure, false);
  });
});
