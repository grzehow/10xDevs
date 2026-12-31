# NOC Priority

A web app that tells a NOC operator which tickets to handle first during a major network outage. The operator uploads a CSV file and gets the tickets ranked by a weighted score of alarm severity, number of affected customers and number of affected services; expanding a row shows what the score is made of. The administrator account can change the weights and view the history of those changes. Uploaded tickets are never stored. The user interface is in Polish.

The requirements are described in [`context/foundation/prd.md`](./context/foundation/prd.md).

## Tech Stack

- [Astro](https://astro.build/) v7 - Modern web framework with server-first rendering
- [React](https://react.dev/) v19 - UI library for interactive components
- [TypeScript](https://www.typescriptlang.org/) v6 - Type-safe JavaScript
- [Tailwind CSS](https://tailwindcss.com/) v4 - Utility-first CSS framework
- [Supabase](https://supabase.com/) - Authentication and backend-as-a-service
- [Cloudflare Workers](https://workers.cloudflare.com/) - Edge deployment runtime

## Prerequisites

- Node.js v22.20.0 (as specified in `.nvmrc`)
- npm (comes with Node.js)

## Getting Started

1. Clone the repository:

```bash
git clone https://github.com/grzehow/10xDevs.git
cd 10xDevs
```

2. Install dependencies:

```bash
npm install
```

3. Set up Supabase and configure environment variables — see [Supabase Configuration](#supabase-configuration) below.

4. Create a `.dev.vars` file for local Cloudflare dev secrets:

```bash
cp .env.example .dev.vars
```

5. Run the development server:

```bash
npm run dev
```

## Available Scripts

- `npm run dev` - Start development server (Cloudflare workerd runtime)
- `npm run build` - Build for production
- `npm run preview` - Preview production build
- `npm run lint` - Run ESLint with type-checked rules
- `npm run lint:fix` - Auto-fix ESLint issues
- `npm run format` - Run Prettier
- `npm test` - Run unit tests (`node:test` over `src/**/*.test.ts`, Node ≥ 22.18)
- `npm run smoke` - Smoke test the auth flow against a running server (`BASE_URL`, defaults to `http://localhost:4321`)

## Project Structure

```md
.
├── src/
│ ├── layouts/ # Astro layouts
│ ├── pages/ # Astro pages
│ │ └── api/ # API endpoints
│ ├── components/ # UI components (Astro & React)
│ └── lib/ # Scoring, CSV upload and other shared logic
├── public/ # Public assets
├── wrangler.jsonc # Cloudflare Workers config
```

## Supabase Configuration

This project uses [Supabase](https://supabase.com/) for authentication. Environment variables are declared via Astro's `astro:env` schema and are treated as **server-only secrets** — they are never exposed to the client.

### First-time setup (local, no cloud project needed)

Requires [Docker](https://www.docker.com/) and ~7 GB RAM.

1. Create your `.env` file:

```bash
cp .env.example .env
```

2. Start the local stack (downloads Docker images on first run):

```bash
npx supabase start
```

3. Copy the credentials printed by the CLI into your `.env` and `.dev.vars`:

```
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_KEY=<anon key from CLI output>
```

4. To stop the stack when done:

```bash
npx supabase stop
```

The local Studio UI is available at `http://localhost:54323`.

Accounts live in Supabase Auth's built-in `auth.users` table. Migrations in `supabase/migrations/` add the tables for weights and weight-change history; the two shared accounts come from `supabase/seed.sql` — see `AGENTS.md`.

### Using a cloud Supabase project instead

If you prefer to use a hosted Supabase project, add these variables to your `.env` and `.dev.vars` files:

| Variable       | Description                                                                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `SUPABASE_URL` | Project URL from Supabase dashboard → Settings → API                                                                                            |
| `SUPABASE_KEY` | `anon` or publishable key from Supabase dashboard → Settings → API Keys. Never the secret or `service_role` key: it bypasses row-level security |

```
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_KEY=<anon-key>
```

A cloud project only runs migrations, not `seed.sql`. Link it and apply the migrations (this creates the scoring weights with their defaults):

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push
```

### Email confirmation (cloud projects)

The local stack already has email confirmation off (`supabase/config.toml`). A cloud project requires it by default; to turn it off:

1. Open the Supabase dashboard for your project
2. Go to **Authentication → Email → Confirm email**
3. Toggle it **off**

### Shared accounts

There is no signup flow. The app uses two shared accounts, told apart by `app_metadata.role`; a user without a role is treated as signed out.

**Local:** `supabase/seed.sql` creates both (dev-only passwords, never reuse them in a hosted project):

| Account  | Email                | Password                 |
| -------- | -------------------- | ------------------------ |
| Operator | `operator@noc.local` | `Operator-Dev-Passw0rd!` |
| Admin    | `admin@noc.local`    | `Admin-Dev-Passw0rd!`    |

The seed runs only on a fresh stack or on reset — on an already running local stack, run `npx supabase db reset`.

> **Never seed a cloud project.** The passwords above are public. `npx supabase db reset --linked` and `npx supabase db push --include-seed` would create these accounts in the hosted database.

**Cloud:**

1. In the Supabase dashboard go to **Authentication → Users → Add user** and create both users with **Auto Confirm User** checked.
2. Disable signups: **Authentication → Sign In / Providers → Allow new users to sign up** off.
3. Assign the roles in the SQL editor:

```sql
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}' where email = '<admin email>';
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"operator"}' where email = '<operator email>';
```

### Auth routes

| Route          | Description                                                                 |
| -------------- | --------------------------------------------------------------------------- |
| `/auth/signin` | Email/password sign-in form                                                 |
| `/`            | CSV upload and ranked list (redirects to `/auth/signin` if unauthenticated) |
| `/dashboard`   | Redirects to `/`                                                            |
| `/admin/*`     | Weights and weight history, admin only (others go to `/`)                   |

Route protection is handled in `src/middleware.ts`. The home page is protected by its matched route (`context.routePattern`). Add other paths to the `PROTECTED_ROUTES` array there to require authentication, or to `ADMIN_ROUTES` to require the admin account.

## Deployment

This project deploys to [Cloudflare Workers](https://workers.cloudflare.com/). Every merge to `master` is deployed automatically by Cloudflare Workers Builds (configured in the Cloudflare dashboard, not in this repo).

To deploy by hand instead:

1. Build the project:

```bash
npm run build
```

2. Deploy with Wrangler:

```bash
npx wrangler deploy
```

Set `SUPABASE_URL` and `SUPABASE_KEY` as secrets in your Cloudflare dashboard or via `npx wrangler secret put`.

## Smoke test

`scripts/smoke.mjs` is a dependency-free Node script that walks the whole auth flow (signup endpoint gone, sign-in as the seeded operator, protected page, sign-out) over HTTP. Run it against the dev server or the production preview after dependency upgrades:

It also calls Supabase directly with the operator’s token to check the access split, so it needs `SUPABASE_URL` and `SUPABASE_KEY`. `npm run smoke` loads them from `.env`.

```bash
npm run dev            # or: npm run build && npm run preview
BASE_URL=http://localhost:4321 npm run smoke
```

It needs a reachable Supabase instance (local or cloud). It defaults to the seeded operator from `supabase/seed.sql`; against a cloud project pass that project's operator and admin credentials. The admin steps change the weights and put them back, which leaves rows in the weight history:

```bash
SMOKE_EMAIL=<operator email> SMOKE_PASSWORD=<operator password> \
SMOKE_ADMIN_EMAIL=<admin email> SMOKE_ADMIN_PASSWORD=<admin password> npm run smoke
```

> **Note:** this script is a fast sanity check that dependency upgrades did not break the build, the Cloudflare adapter or the app's main flows. It does not replace the unit tests (`npm test`) or the Playwright tests in `tests/e2e/`.

## CI

GitHub Actions runs two jobs on every push and PR to `master`:

- **ci** — lint, `astro check` and build. Configure `SUPABASE_URL` and `SUPABASE_KEY` as repository secrets for the build step.
- **smoke** — starts a local Supabase via the Supabase CLI, builds, serves the production preview on the Cloudflare runtime and runs `npm run smoke` against it. No secrets required.

## License

MIT
