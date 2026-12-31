import { defineMiddleware } from "astro:middleware";
import { decideGate } from "@/lib/gate";
import { resolveSession } from "@/lib/session";
import { serviceUnavailableResponse } from "@/lib/service-unavailable";
import { createClient } from "@/lib/supabase";

// Path prefixes. The home page is not listed: as a prefix "/" would match every path, sign-in included.
const PROTECTED_ROUTES: string[] = [];
const ADMIN_ROUTES = ["/admin"];

export const onRequest = defineMiddleware(async (context, next) => {
  const supabase = createClient(context.request.headers, context.cookies);

  context.locals.user = null;
  context.locals.role = null;

  // Fail closed: only an "ok" session (known role) fills locals; everything else is treated as signed out.
  const session = supabase ? await resolveSession(supabase) : null;
  if (session?.status === "ok") {
    context.locals.user = session.user;
    context.locals.role = session.role;
  }

  const decision = decideGate(session, {
    // The matched route, not the request path, so that variants such as "//" cannot reach the home page unguarded.
    isProtected:
      context.routePattern === "/" || PROTECTED_ROUTES.some((route) => context.url.pathname.startsWith(route)),
    isAdmin: ADMIN_ROUTES.some((route) => context.url.pathname.startsWith(route)),
  });

  // Unavailable is already logged by resolveSession; the login form cannot work during an auth outage.
  if (decision.action === "unavailable") return serviceUnavailableResponse();
  if (decision.action === "redirect") return context.redirect(decision.to);

  return next();
});
