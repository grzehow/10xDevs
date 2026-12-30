import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { signInErrorMessage, signInErrorPath } from "./signin-errors.ts";

void describe("sign-in errors", () => {
  void it("shows Polish text for each code the app redirects with", () => {
    for (const code of ["invalid", "unavailable", "not_configured", "failed"] as const) {
      assert.equal(signInErrorPath(code), `/auth/signin?error=${code}`);
      assert.ok(signInErrorMessage(code));
    }
    assert.equal(signInErrorMessage("invalid"), "Nieprawidłowy e-mail lub hasło.");
  });

  void it("shows nothing for text that is not one of the codes", () => {
    for (const code of [null, "", "Hasło wygasło, wyślij je na adres...", "toString", "__proto__"]) {
      assert.equal(signInErrorMessage(code), null);
    }
  });
});
