// Smoke test: proves the built app, the Cloudflare adapter, the Supabase auth flow and the admin weights save still work together.
// Zero dependencies on purpose. Run against a live server: BASE_URL=http://localhost:4321 node scripts/smoke.mjs

const BASE_URL = process.env.BASE_URL ?? "http://localhost:4321";
// Seeded operator from supabase/seed.sql; override both for a cloud project.
const email = process.env.SMOKE_EMAIL ?? "operator@noc.local";
const password = process.env.SMOKE_PASSWORD ?? "Operator-Dev-Passw0rd!";
// Seeded admin. The admin steps read the current weights, set `major`, `customer` and `service` to 12, 4 and 2 and write
// the originals back, so against a cloud project they leave the weights as found and add up to six history rows.
const adminEmail = process.env.SMOKE_ADMIN_EMAIL ?? "admin@noc.local";
const adminPassword = process.env.SMOKE_ADMIN_PASSWORD ?? "Admin-Dev-Passw0rd!";
const jar = new Map();

function cookieHeader() {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function storeCookies(response) {
  for (const raw of response.headers.getSetCookie()) {
    const [pair, ...attrs] = raw.split(";");
    const [name, ...rest] = pair.split("=");
    const expired = attrs.some((a) => /max-age=0/i.test(a.trim()));
    if (expired) jar.delete(name.trim());
    else jar.set(name.trim(), rest.join("="));
  }
}

async function request(path, { method = "GET", form, multipart } = {}) {
  const response = await fetch(BASE_URL + path, {
    method,
    redirect: "manual",
    headers: {
      Cookie: cookieHeader(),
      Origin: BASE_URL,
      ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : multipart,
  });
  storeCookies(response);
  return { status: response.status, location: response.headers.get("location") ?? "", text: await response.text() };
}

function csvUpload(csv) {
  const body = new FormData();
  body.append("file", new Blob([csv], { type: "text/csv" }), "smoke.csv");
  return body;
}

const WEIGHT_KEYS = ["warning", "minor", "major", "critical", "customer", "service"];

// The weights exactly as the form shows them (pl-PL strings such as "2,5"), read before the first write so they can
// be restored byte for byte. Stays null if the read fails.
let original = null;

// The time of the newest history entry before the first write ("" for an empty history), so that an entry left by an
// earlier run cannot pass for this run's restore. Stays null if the history was not read.
let newestBefore = null;

// Everything from the first history entry on, and the time that entry shows.
const newestSave = (text) => text.split(/<li[^>]*?\sdata-save\b/)[1] ?? "";
const saveTime = (entry) => /<time[^>]*\sdatetime="([^"]*)"/.exec(entry)?.[1] ?? "";

async function readWeights() {
  const history = await request("/admin/history");
  newestBefore = history.status === 200 ? saveTime(newestSave(history.text)) : null;
  const response = await request("/admin/weights");
  const found = {};
  for (const key of WEIGHT_KEYS) {
    const tag = new RegExp(`<input[^>]*name="${key}"[^>]*>`).exec(response.text)?.[0];
    const value = tag === undefined ? undefined : /value="([^"]*)"/.exec(tag)?.[1];
    if (value !== undefined) found[key] = value;
  }
  original = Object.keys(found).length === WEIGHT_KEYS.length ? found : null;
  return response;
}

const SAVED_WEIGHTS = { major: 12, customer: 4, service: 2 };

// Never writes unless the current weights were read, so a failed read cannot overwrite them with made-up values.
const saveWeights = (overrides = {}) =>
  original
    ? request("/admin/weights", { method: "POST", form: { ...original, ...overrides } })
    : Promise.resolve({ status: 0, location: "", text: "current weights were not read" });

// The newest history entry is the restore save: the admin's, holding every weight whose original differs from what was
// saved. If none differ, no row was written and there is nothing to look for. The number of entries is never checked,
// because history accumulates across runs.
function newestSaveShowsRestore(text) {
  if (original === null) return false;
  const changed = Object.entries(SAVED_WEIGHTS)
    .map(([key, saved]) => [key, Number(original[key].replace(",", ".")), saved])
    .filter(([, before, saved]) => before !== saved);
  if (changed.length === 0) return true;
  const newest = newestSave(text);
  return (
    newestBefore !== null &&
    saveTime(newest) !== newestBefore &&
    /^[^>]*data-account="admin"/.test(newest) &&
    changed.every(([key, before]) => new RegExp(`<li[^>]*data-weight="${key}"[^>]*data-new="${before}"`).test(newest))
  );
}

// The operator goes around the app, straight to Supabase, with a real token of their own. pgTAP makes up the JWT claims;
// these steps prove the policies hold for the claims Supabase actually issues. Every write is shaped to change nothing
// even if a rule is broken (current values, a filter matching no row, a duplicate key), except the history insert.
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;
let operatorToken = null;
let weightsBefore = null;

async function supabaseRequest(path, { method = "GET", body, token = operatorToken } = {}) {
  if (!supabaseUrl || !supabaseKey) return { status: 0, location: "SUPABASE_URL / SUPABASE_KEY not set", text: "" };
  const response = await fetch(supabaseUrl + path, {
    method,
    headers: {
      apikey: supabaseKey,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, location: "", text: await response.text() };
}

const WEIGHTS_PATH = "/rest/v1/scoring_weights";
const readWeightRows = () => supabaseRequest(`${WEIGHTS_PATH}?select=key,value&order=key`);

async function operatorApiSignin() {
  const response = await supabaseRequest("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
    token: null,
  });
  operatorToken = response.status === 200 ? JSON.parse(response.text).access_token : null;
  return response;
}

// Positive control: without it, every denial below would also pass for a token that does not work at all.
async function operatorReadsWeights() {
  const response = await readWeightRows();
  if (response.status === 200) weightsBefore = JSON.parse(response.text);
  return response;
}

const currentValue = (key) => weightsBefore?.find((row) => row.key === key)?.value;

const denied = (text) => text.includes('"42501"');
const noRows = (text) => text === "[]";

// Disguised spellings of the admin paths. Whatever the server answers, it must not be an admin screen or a save.
const ADMIN_PATH_VARIANTS = [
  "/admin/weights/",
  "//admin/weights",
  "/ADMIN/weights",
  "/%61dmin/weights",
  "/admin%2Fweights",
  "/%61dmin/history",
  "//admin/history",
];

async function probeAdminVariants() {
  const form = Object.fromEntries(WEIGHT_KEYS.map((key) => [key, String(currentValue(key)).replace(".", ",")]));
  const leaks = [];
  for (const path of ADMIN_PATH_VARIANTS) {
    for (const options of [{}, { method: "POST", form }]) {
      const { text, location } = await request(path, options);
      if (/name="major"|data-save\b|Historia zmian wag/.test(text) || location.includes("saved=1")) {
        leaks.push(`${options.method ?? "GET"} ${path}`);
      }
    }
  }
  return { status: leaks.length === 0 ? 200 : 0, location: leaks.join(", "), text: "" };
}

function clearSession() {
  jar.clear();
  return request("/");
}

// Anonymous requests that could slip past a guard on the home page. Whatever the server answers, there must be no
// upload form and no ranked list.
async function probeHomeVariants() {
  const upload = csvUpload("ticket_id,severity,number_of_customers,number_of_services\nSMOKE-ANON,minor,0,0\n");
  const probes = [["//"], ["/index"], ["/", { method: "POST", multipart: upload }]];
  const leaks = [];
  for (const [path, options = {}] of probes) {
    const { text } = await request(path, options);
    if (/name="file"|data-ticket-id=/.test(text)) leaks.push(`${options.method ?? "GET"} ${path}`);
  }
  return { status: leaks.length === 0 ? 200 : 0, location: leaks.join(", "), text: "" };
}

const steps = [
  ["home redirects anonymous user", () => request("/"), { status: 302, location: "/auth/signin" }],
  ["/dashboard redirects to home", () => request("/dashboard"), { status: 307, location: "/" }],
  ["anonymous user gets no upload form by another path or method", probeHomeVariants, { status: 200 }],
  [
    "weights screen redirects anonymous user",
    () => request("/admin/weights"),
    { status: 302, location: "/auth/signin" },
  ],
  [
    "history screen redirects anonymous user",
    () => request("/admin/history"),
    { status: 302, location: "/auth/signin" },
  ],
  [
    "signup endpoint is gone",
    () => request("/api/auth/signup", { method: "POST", form: { email, password } }),
    { status: 404 },
  ],
  [
    "signin rejects wrong password",
    () => request("/api/auth/signin", { method: "POST", form: { email, password: "wrong" } }),
    { status: 302, location: "/auth/signin?error=invalid" },
  ],
  [
    "signin accepts correct password",
    () => request("/api/auth/signin", { method: "POST", form: { email, password } }),
    { status: 302, location: "/" },
  ],
  [
    "home renders for signed-in user",
    () => request("/"),
    { status: 200, bodyCheck: (text) => text.includes('name="file"') },
  ],
  ["weights screen redirects operator", () => request("/admin/weights"), { status: 302, location: "/" }],
  ["history screen redirects operator", () => request("/admin/history"), { status: 302, location: "/" }],
  ["operator gets an API token", operatorApiSignin, { status: 200, bodyCheck: () => operatorToken !== null }],
  [
    "operator reads all six weights through the API",
    operatorReadsWeights,
    { status: 200, bodyCheck: () => weightsBefore?.length === WEIGHT_KEYS.length },
  ],
  [
    "operator cannot save weights through the admin form",
    () =>
      request("/admin/weights", {
        method: "POST",
        form: Object.fromEntries(WEIGHT_KEYS.map((key) => [key, "7"])),
      }),
    { status: 302, location: "/" },
  ],
  ["operator reaches no admin screen by a disguised path", probeAdminVariants, { status: 200 }],
  [
    "operator API update of a weight changes no row",
    () => supabaseRequest(`${WEIGHTS_PATH}?key=eq.major`, { method: "PATCH", body: { value: currentValue("major") } }),
    { status: 200, bodyCheck: noRows },
  ],
  [
    "operator API call of the save function is denied",
    () =>
      supabaseRequest("/rest/v1/rpc/update_scoring_weights", {
        method: "POST",
        body: Object.fromEntries(WEIGHT_KEYS.map((key) => [`p_${key}`, currentValue(key)])),
      }),
    { status: 403, bodyCheck: denied },
  ],
  [
    "operator API insert of a weight is denied",
    () => supabaseRequest(WEIGHTS_PATH, { method: "POST", body: { key: "major", value: 1 } }),
    { status: 403, bodyCheck: denied },
  ],
  [
    "operator API delete of weights is denied",
    () => supabaseRequest(`${WEIGHTS_PATH}?key=eq.none`, { method: "DELETE" }),
    { status: 403, bodyCheck: denied },
  ],
  [
    "operator API read of the history returns nothing",
    () => supabaseRequest("/rest/v1/scoring_weight_changes?select=*"),
    { status: 200, bodyCheck: noRows },
  ],
  [
    "operator API insert into the history is denied",
    () =>
      supabaseRequest("/rest/v1/scoring_weight_changes", {
        method: "POST",
        body: { key: "major", old_value: 1, new_value: 1, account: "operator" },
      }),
    { status: 403, bodyCheck: denied },
  ],
  [
    "anonymous API read of weights is denied",
    () => supabaseRequest(`${WEIGHTS_PATH}?select=*`, { token: null }),
    { status: 401, bodyCheck: denied },
  ],
  [
    "weights are unchanged after the operator attempts",
    readWeightRows,
    { status: 200, bodyCheck: (text) => JSON.stringify(JSON.parse(text)) === JSON.stringify(weightsBefore) },
  ],
  [
    "home ranks uploaded csv",
    () =>
      request("/", {
        method: "POST",
        multipart: csvUpload(
          "ticket_id,severity,number_of_customers,number_of_services\nSMOKE-LOW,warning,0,0\nSMOKE-HIGH,critical,1,1\n",
        ),
      }),
    {
      status: 200,
      bodyCheck: (text) => {
        const high = text.indexOf('data-ticket-id="SMOKE-HIGH"');
        // 15 + 3×1 + 1×1 = 19, rendered with the pl-PL formatter on the real runtime.
        // The breakdown renders SMOKE-HIGH's customers component as 1 × 3,0 = 3,0. Match the whole line:
        // the weight 3,0 alone appears on every row. \s* absorbs the JSX line break before the points.
        return (
          high !== -1 &&
          high < text.indexOf('data-ticket-id="SMOKE-LOW"') &&
          text.includes("19,0") &&
          text.includes("<details") &&
          ["severity", "customers", "services"].every((c) => text.includes(`data-component="${c}"`)) &&
          /1 × 3,0 =\s*3,0/.test(text)
        );
      },
    },
  ],
  [
    "home rejects file with a bad row",
    () =>
      request("/", {
        method: "POST",
        multipart: csvUpload(
          "ticket_id,severity,number_of_customers,number_of_services\nSMOKE-OK,minor,0,0\nSMOKE-BAD,urgent,0,0\n",
        ),
      }),
    {
      status: 200,
      // Valid row first, so skipping the bad row would render SMOKE-OK. data-error tells a file error from a weights
      // failure (same alert), and data-reason and data-line name the problem, without asserting its Polish copy.
      bodyCheck: (text) =>
        text.includes('data-error="file"') &&
        text.includes('data-reason="unknown_severity"') &&
        text.includes('data-line="3"') &&
        text.includes('data-column="severity"') &&
        !text.includes("data-ticket-id="),
    },
  ],
  [
    "home names a wrong separator",
    () =>
      request("/", {
        method: "POST",
        multipart: csvUpload("ticket_id;severity;number_of_customers;number_of_services\nSMOKE-SEMI;minor;0;0\n"),
      }),
    {
      status: 200,
      bodyCheck: (text) => text.includes('data-reason="wrong_separator"') && !text.includes("data-ticket-id="),
    },
  ],
  [
    "home names a header-only file",
    () =>
      request("/", {
        method: "POST",
        multipart: csvUpload("ticket_id,severity,number_of_customers,number_of_services\n"),
      }),
    { status: 200, bodyCheck: (text) => text.includes('data-reason="header_only"') },
  ],
  [
    "home accepts a corrected file after a rejected one",
    async () => {
      const header = "ticket_id,severity,number_of_customers,number_of_services\n";
      const bad = await request("/", {
        method: "POST",
        multipart: csvUpload(`${header}SMOKE-FIX,urgent,0,0\n`),
      });
      const fixed = await request("/", {
        method: "POST",
        multipart: csvUpload(`${header}SMOKE-FIX,minor,0,0\n`),
      });
      return { ...fixed, status: bad.status === 200 ? fixed.status : bad.status, bad };
    },
    {
      status: 200,
      bodyCheck: (text, actual) =>
        actual.bad.text.includes('data-reason="unknown_severity"') && text.includes('data-ticket-id="SMOKE-FIX"'),
    },
  ],
  [
    "home renders asymmetric customers and services",
    () =>
      request("/", {
        method: "POST",
        multipart: csvUpload("ticket_id,severity,number_of_customers,number_of_services\nSMOKE-ASYM,major,2,5\n"),
      }),
    {
      status: 200,
      // PRD default weights, as in the 19,0 step: 10 + 3×2 + 1×5 = 21. Swapped counts would render 5 × 3,0 and 2 × 1,0.
      bodyCheck: (text) =>
        text.includes('data-ticket-id="SMOKE-ASYM"') &&
        text.includes("21,0") &&
        /2 × 3,0 =\s*6,0/.test(text) &&
        /5 × 1,0 =\s*5,0/.test(text),
    },
  ],
  [
    "home renders the same list for the same file",
    async () => {
      // PRD default weights, as in the 19,0 step: C 15+0+0 = 15 and M 10+0+5 = 15 (higher severity first); B, a, b
      // 5+3+1 = 9 (code-point order B < a < b; localeCompare would differ); W 1+6+0 = 7.
      const csv =
        "ticket_id,severity,number_of_customers,number_of_services\nREPRO-b,minor,1,1\nREPRO-W,warning,2,0\n" +
        "REPRO-M,major,0,5\nREPRO-a,minor,1,1\nREPRO-C,critical,0,0\nREPRO-B,minor,1,1\n";
      const first = await request("/", { method: "POST", multipart: csvUpload(csv) });
      const second = await request("/", { method: "POST", multipart: csvUpload(csv) });
      return { ...first, status: first.status === 200 ? second.status : first.status, second };
    },
    {
      status: 200,
      bodyCheck: (text, actual) => {
        const list = (body) => /<ol[\s\S]*?<\/ol>/.exec(body)?.[0] ?? "";
        const ids = [...list(text).matchAll(/data-ticket-id="([^"]+)"/g)].map((m) => m[1]);
        return (
          list(text) !== "" &&
          list(text) === list(actual.second.text) &&
          ids.join() === "REPRO-C,REPRO-M,REPRO-B,REPRO-a,REPRO-b,REPRO-W"
        );
      },
    },
  ],
  ["signout clears session", () => request("/api/auth/signout", { method: "POST" }), { status: 302, location: "/" }],
  ["home redirects after signout", () => request("/"), { status: 302, location: "/auth/signin" }],
  // Admin part. A step that fails or throws is recorded and the run goes on, so the restore step still executes and
  // writes back the weights read below.
  ["cookie jar cleared", clearSession, { status: 302, location: "/auth/signin" }],
  [
    "admin signin accepts correct password",
    () => request("/api/auth/signin", { method: "POST", form: { email: adminEmail, password: adminPassword } }),
    { status: 302, location: "/" },
  ],
  ["admin reads current weights", readWeights, { status: 200, bodyCheck: () => original !== null }],
  [
    "admin saves major=12, customer=4, service=2",
    () => saveWeights(SAVED_WEIGHTS),
    { status: 302, location: "/admin/weights?saved=1" },
  ],
  [
    "upload ranks with the new weights",
    () =>
      request("/", {
        method: "POST",
        multipart: csvUpload("ticket_id,severity,number_of_customers,number_of_services\nSMOKE-WEIGHTS,major,2,5\n"),
      }),
    {
      status: 200,
      // 12 + 4×2 + 2×5 = 30. A customer fallback to 3 gives 28, a service fallback to 1 gives 25, a customer↔service
      // swap 36, a stale major of 10 gives 28. original !== null: the restore step depends on the read.
      bodyCheck: (text) =>
        original !== null &&
        text.includes('data-ticket-id="SMOKE-WEIGHTS"') &&
        text.includes("30,0") &&
        /2 × 4,0 =\s*8,0/.test(text) &&
        /5 × 2,0 =\s*10,0/.test(text),
    },
  ],
  ["admin restores original weights", () => saveWeights(), { status: 302, location: "/admin/weights?saved=1" }],
  [
    "history shows the restore save first",
    () => request("/admin/history"),
    { status: 200, bodyCheck: newestSaveShowsRestore },
  ],
  ["admin signout", () => request("/api/auth/signout", { method: "POST" }), { status: 302, location: "/" }],
  [
    "weights screen redirects after admin signout",
    () => request("/admin/weights"),
    { status: 302, location: "/auth/signin" },
  ],
];

let failed = 0;
for (const [name, run, expected] of steps) {
  let actual;
  try {
    actual = await run();
  } catch (error) {
    actual = { status: 0, location: String(error), text: "" };
  }
  const ok =
    actual.status === expected.status &&
    // "/" is a prefix of every path, so it has to match exactly.
    (expected.location === undefined ||
      (expected.location === "/" ? actual.location === "/" : actual.location.startsWith(expected.location))) &&
    (expected.bodyCheck === undefined || expected.bodyCheck(actual.text, actual));
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  -> ${actual.status} ${actual.location}`);
  if (!ok) {
    failed++;
    console.log(`      expected ${expected.status} ${expected.location ?? ""}`);
  }
}

console.log(failed ? `\n${failed} step(s) failed` : "\nAll smoke steps passed");
process.exit(failed ? 1 : 0);
