import type { SessionRole } from "./session.ts";

/** What the gate needs to know about the visitor; `Session` from `resolveSession` satisfies it, `null` means no client. */
export type GateSession =
  { status: "ok"; role: SessionRole } | { status: "anonymous" | "unavailable" | "role-rejected" } | null;

export type GateDecision = { action: "next" } | { action: "redirect"; to: string } | { action: "unavailable" };

export interface GateRoute {
  isProtected: boolean;
  isAdmin: boolean;
}

/**
 * The access decision of the middleware, kept free of Astro so it can be unit-tested. Fails closed: only an `ok`
 * session passes a protected or admin route. An auth outage on such a route is `unavailable` (the login form cannot
 * work either), never a redirect; on a public route it changes nothing.
 */
export function decideGate(session: GateSession, route: GateRoute): GateDecision {
  const guarded = route.isProtected || route.isAdmin;
  if (!guarded) return { action: "next" };

  if (session?.status === "unavailable") return { action: "unavailable" };
  if (session?.status !== "ok") return { action: "redirect", to: "/auth/signin" };

  if (route.isAdmin && session.role !== "admin") return { action: "redirect", to: "/dashboard" };
  return { action: "next" };
}
