import assert from "node:assert/strict";
import { describe, mock, test } from "node:test";
import { MAX_BYTES, type Weights } from "./ranking.ts";
import { describeRejection } from "./upload-errors.ts";
import { rankUpload } from "./upload.ts";

const HEADER = "ticket_id,severity,number_of_customers,number_of_services";
const W: Weights = { warning: 1, minor: 5, major: 10, critical: 15, customer: 3, service: 1 };
const DASHBOARD_URL = "http://localhost/dashboard";

const loader = (weights: Weights | null = W) => {
  const stub = {
    calls: 0,
    load: () => {
      stub.calls++;
      return Promise.resolve(weights);
    },
  };
  return stub;
};

const post = (body: BodyInit, headers?: HeadersInit) => new Request(DASHBOARD_URL, { method: "POST", body, headers });
const upload = (file: FormDataEntryValue) => {
  const form = new FormData();
  form.append("file", file);
  return post(form);
};
const csvFile = (...rows: string[]) => new File([[HEADER, ...rows].join("\n")], "t.csv", { type: "text/csv" });

/** Runs `rankUpload` with console.warn mocked and returns the result with every logged entry. */
const warned = async (...args: Parameters<typeof rankUpload>) => {
  const spy = mock.method(console, "warn", () => undefined);
  try {
    const result = await rankUpload(...args);
    return { result, logged: spy.mock.calls.map((call) => call.arguments[0] as Record<string, unknown>) };
  } finally {
    spy.mock.restore();
  }
};

void describe("rankUpload", () => {
  void test("rejects oversized Content-Length before reading the body", async () => {
    const stub = loader();
    const request = post("small", { "content-length": String(MAX_BYTES + 65_537) });
    assert.equal(request.headers.get("content-length"), String(MAX_BYTES + 65_537));
    const { result, logged } = await warned(request, stub.load);
    assert.deepEqual(result, { ok: false, error: "file", rejection: { reason: "file_too_large" } });
    assert.deepEqual(logged, [{ event: "upload.rejected", reason: "file_too_large" }]);
    assert.equal(stub.calls, 0);
  });

  void test("rejects a non-multipart body, and logs its cause", async () => {
    const stub = loader();
    const { result, logged } = await warned(post("hello", { "content-type": "text/plain" }), stub.load);
    assert.deepEqual(result, { ok: false, error: "file", rejection: { reason: "unreadable_upload" } });
    assert.equal(logged.length, 1);
    assert.equal(logged[0]?.event, "upload.rejected");
    assert.equal(logged[0]?.reason, "unreadable_upload");
    assert.ok(!("rows" in (logged[0] ?? {})));
    const error = logged[0]?.error as { name?: unknown } | undefined;
    assert.equal(typeof error?.name, "string");
    assert.equal(stub.calls, 0);
  });

  void test("rejects multipart without a file field", async () => {
    const stub = loader();
    const form = new FormData();
    form.append("other", "x");
    const { result, logged } = await warned(post(form), stub.load);
    assert.deepEqual(result, { ok: false, error: "file", rejection: { reason: "unreadable_upload" } });
    assert.deepEqual(logged, [{ event: "upload.rejected", reason: "unreadable_upload" }]);
    assert.equal(stub.calls, 0);
  });

  void test("rejects a file field sent as a string", async () => {
    const stub = loader();
    const { result, logged } = await warned(upload("T1,major,2,5"), stub.load);
    assert.deepEqual(result, { ok: false, error: "file", rejection: { reason: "unreadable_upload" } });
    assert.deepEqual(logged, [{ event: "upload.rejected", reason: "unreadable_upload" }]);
    assert.equal(stub.calls, 0);
  });

  void test("rejects a file over MAX_BYTES", async () => {
    const stub = loader();
    const { result, logged } = await warned(upload(new File(["a".repeat(MAX_BYTES + 1)], "t.csv")), stub.load);
    assert.deepEqual(result, { ok: false, error: "file", rejection: { reason: "file_too_large" } });
    assert.deepEqual(logged, [{ event: "upload.rejected", reason: "file_too_large" }]);
    assert.equal(stub.calls, 0);
  });

  void test("a file of exactly MAX_BYTES passes the size guard", async () => {
    const stub = loader();
    const { result } = await warned(upload(new File(["a".repeat(MAX_BYTES)], "t.csv")), stub.load);
    assert.deepEqual(result, {
      ok: false,
      error: "file",
      rejection: { reason: "missing_column", rows: 0, line: 1, column: "ticket_id" },
    });
    assert.equal(stub.calls, 1);
  });

  void test("reports a weights failure", async () => {
    const stub = loader(null);
    const { result, logged } = await warned(upload(csvFile("T1,major,2,5")), stub.load);
    assert.deepEqual(result, { ok: false, error: "weights" });
    assert.deepEqual(logged, []);
    assert.equal(stub.calls, 1);
  });

  void test("reports a weights failure when the loader throws, and logs the cause", async () => {
    const cause = new Error("network down");
    const throwing = () => Promise.reject(cause);
    const logged = mock.method(console, "error", () => undefined);
    try {
      assert.deepEqual(await rankUpload(upload(csvFile("T1,major,2,5")), throwing), { ok: false, error: "weights" });
      assert.deepEqual(
        logged.mock.calls.map((call) => call.arguments),
        [
          [
            {
              event: "upload.weights_load_threw",
              error: { name: "Error", message: "network down", stack: cause.stack },
            },
          ],
        ],
      );
    } finally {
      logged.mock.restore();
    }
  });

  void test("passes a parser rejection through, with its line, and logs it once", async () => {
    const stub = loader();
    const { result, logged } = await warned(upload(csvFile("T1,major,2,5", "T2,urgent,0,0")), stub.load);
    assert.deepEqual(result, {
      ok: false,
      error: "file",
      rejection: { reason: "unknown_severity", rows: 2, line: 3, column: "severity" },
    });
    assert.deepEqual(logged, [{ event: "upload.rejected", reason: "unknown_severity", rows: 2 }]);
  });

  void test("never logs or shows a ticket id or a cell value", async () => {
    const stub = loader();
    const secrets = ["SECRET-TICKET-77", "leaky-severity-xyz"];
    const { result, logged } = await warned(upload(csvFile(`${secrets[0]},${secrets[1]},2,5`)), stub.load);
    assert.ok(!result.ok && result.error === "file");
    assert.equal(result.rejection.reason, "unknown_severity");
    const everything = JSON.stringify([logged, result.rejection, describeRejection(result.rejection)]);
    for (const secret of secrets) assert.ok(!everything.includes(secret), `${secret} leaked`);
    assert.equal(logged.length, 1);
  });

  void test("ranks a valid file without logging a rejection", async () => {
    const stub = loader();
    const { result, logged } = await warned(upload(csvFile("T1,major,2,5")), stub.load);
    assert.deepEqual(result, {
      ok: true,
      tickets: [
        {
          rank: 1,
          ticketId: "T1",
          severity: "major",
          customers: 2,
          services: 5,
          points: { severity: 10, customers: 6, services: 5 },
          score: 21,
        },
      ],
      weights: W,
    });
    assert.deepEqual(logged, []);
  });

  void test("reads weights on every call", async () => {
    const first = await rankUpload(upload(csvFile("T1,major,2,5")), loader().load);
    assert.ok(first.ok);
    assert.equal(first.tickets[0]?.score, 21);

    const stub = loader({ warning: 1, minor: 5, major: 12, critical: 15, customer: 4, service: 2 });
    const second = await rankUpload(upload(csvFile("T1,major,2,5")), stub.load);
    assert.ok(second.ok);
    assert.deepEqual(second.tickets[0]?.points, { severity: 12, customers: 8, services: 10 });
    assert.equal(second.tickets[0]?.score, 30);
    assert.equal(stub.calls, 1);
  });
});
