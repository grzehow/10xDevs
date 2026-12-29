export const UNAVAILABLE_MESSAGE = "Usługa logowania jest chwilowo niedostępna. Spróbuj ponownie za chwilę.";

const PAGE = `<!doctype html>
<html lang="pl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Usługa niedostępna</title>
  </head>
  <body>
    <main style="font-family: system-ui, sans-serif; max-width: 32rem; margin: 4rem auto; padding: 0 1rem">
      <h1>503</h1>
      <p>${UNAVAILABLE_MESSAGE}</p>
    </main>
  </body>
</html>
`;

/** A self-contained 503 page: it must not depend on Supabase, the layout or config status, which may be what is down. */
export function serviceUnavailableResponse(): Response {
  return new Response(PAGE, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Retry-After": "30",
      "Cache-Control": "no-store",
    },
  });
}
