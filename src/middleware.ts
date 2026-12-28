import { defineMiddleware } from "astro:middleware";
import { resolveSession } from "@/lib/session";
import { serviceUnavailableResponse } from "@/lib/service-unavailable";
import { createClient } from "@/lib/supabase";

const PROTECTED_ROUTES = ["/dashboard"];
const ADMIN_ROUTES = ["/admin"];

export const onRequest = defineMiddleware(async (context, next) => {
  const supabase = createClient(context.request.headers, context.cookies);

  context.locals.user = null;
  context.locals.role = null;

  const isProtected = PROTECTED_ROUTES.some((route) => context.url.pathname.startsWith(route));
  const isAdmin = ADMIN_ROUTES.some((route) => context.url.pathname.startsWith(route));

  if (supabase) {
    // Fail closed: only an "ok" session (known role) fills locals; everything else is treated as signed out.
    const session = await resolveSession(supabase);
    if (session.status === "ok") {
      context.locals.user = session.user;
      context.locals.role = session.role;
    } else if (session.status === "unavailable" && (isProtected || isAdmin)) {
      // The login form cannot work during an auth outage, so do not redirect to it (already logged by resolveSession).
      return serviceUnavailableResponse();
    }
  }

  if (isProtected) {
    if (!context.locals.user) {
      return context.redirect("/auth/signin");
    }
  }

  if (isAdmin) {
    if (!context.locals.user) {
      return context.redirect("/auth/signin");
    }
    if (context.locals.role !== "admin") {
      return context.redirect("/dashboard");
    }
  }

  return next();
});
