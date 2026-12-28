import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { decideGate, type GateSession } from "./gate.ts";

const PUBLIC = { isProtected: false, isAdmin: false };
const PROTECTED = { isProtected: true, isAdmin: false };
const ADMIN = { isProtected: false, isAdmin: true };

const NEXT = { action: "next" };
const SIGN_IN = { action: "redirect", to: "/auth/signin" };
const DASHBOARD = { action: "redirect", to: "/dashboard" };
const UNAVAILABLE = { action: "unavailable" };

const operator: GateSession = { status: "ok", role: "operator" };
const admin: GateSession = { status: "ok", role: "admin" };

void describe("decideGate", () => {
  void test("lets everyone through a public route, even during an auth outage", () => {
    for (const session of [
      operator,
      admin,
      null,
      { status: "anonymous" },
      { status: "unavailable" },
    ] as GateSession[]) {
      assert.deepEqual(decideGate(session, PUBLIC), NEXT);
    }
  });

  void test("lets an operator and an admin through a protected route", () => {
    assert.deepEqual(decideGate(operator, PROTECTED), NEXT);
    assert.deepEqual(decideGate(admin, PROTECTED), NEXT);
  });

  void test("sends an anonymous, role-rejected or client-less visitor from a protected route to sign-in", () => {
    for (const session of [{ status: "anonymous" }, { status: "role-rejected" }, null] as GateSession[]) {
      assert.deepEqual(decideGate(session, PROTECTED), SIGN_IN);
    }
  });

  void test("answers 503 instead of a redirect when auth is unavailable on a protected or admin route", () => {
    const outage: GateSession = { status: "unavailable" };
    assert.deepEqual(decideGate(outage, PROTECTED), UNAVAILABLE);
    assert.deepEqual(decideGate(outage, ADMIN), UNAVAILABLE);
  });

  void test("lets only an admin through an admin route", () => {
    assert.deepEqual(decideGate(admin, ADMIN), NEXT);
  });

  void test("sends an operator from an admin route to the dashboard, not to sign-in", () => {
    assert.deepEqual(decideGate(operator, ADMIN), DASHBOARD);
  });

  void test("sends an anonymous, role-rejected or client-less visitor from an admin route to sign-in", () => {
    for (const session of [{ status: "anonymous" }, { status: "role-rejected" }, null] as GateSession[]) {
      assert.deepEqual(decideGate(session, ADMIN), SIGN_IN);
    }
  });

  void test("treats a route that is both protected and admin as an admin route", () => {
    const both = { isProtected: true, isAdmin: true };
    assert.deepEqual(decideGate(operator, both), DASHBOARD);
    assert.deepEqual(decideGate(admin, both), NEXT);
  });
});
