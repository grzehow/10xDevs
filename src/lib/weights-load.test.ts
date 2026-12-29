import assert from "node:assert/strict";
import { describe, mock, test } from "node:test";
import { readWeights, type WeightsSource } from "./weights-load.ts";

const ROWS = [
  { key: "warning", value: 1 },
  { key: "minor", value: "5.00" },
  { key: "major", value: 10 },
  { key: "critical", value: 15 },
  { key: "customer", value: 3 },
  { key: "service", value: 1 },
];

type Result = Awaited<ReturnType<ReturnType<WeightsSource["from"]>["select"]>>;

const client = (result: Result) => {
  const stub = {
    calls: [] as [string, string][],
    source: {
      from: (table: string) => ({
        select: (columns: string) => {
          stub.calls.push([table, columns]);
          return Promise.resolve(result);
        },
      }),
    } satisfies WeightsSource,
  };
  return stub;
};

/** Run `fn` with console.error captured; returns its result and the logged single-argument calls. */
const capture = async <T>(fn: () => Promise<T>) => {
  const error = mock.method(console, "error", () => undefined);
  try {
    const value = await fn();
    return { value, errors: error.mock.calls.map((call) => call.arguments) };
  } finally {
    error.mock.restore();
  }
};

void describe("readWeights", () => {
  void test("returns the parsed weights and logs nothing", async () => {
    const stub = client({ data: ROWS, error: null });
    const { value, errors } = await capture(() => readWeights(stub.source, "/dashboard"));
    assert.deepEqual(value, { warning: 1, minor: 5, major: 10, critical: 15, customer: 3, service: 1 });
    assert.deepEqual(stub.calls, [["scoring_weights", "key, value"]]);
    assert.deepEqual(errors, []);
  });

  void test("logs a query error with its code and returns null", async () => {
    const error = { message: "relation does not exist", details: "d", hint: "", code: "42P01" };
    const { value, errors } = await capture(() => readWeights(client({ data: null, error }).source, "/admin/weights"));
    assert.equal(value, null);
    assert.deepEqual(errors, [
      [{ event: "weights.load_failed", route: "/admin/weights", error: { name: "PostgrestError", code: "42P01" } }],
    ]);
  });

  void test("logs the message of a network error", async () => {
    const error = { message: "TypeError: fetch failed", details: "stack", hint: "", code: "" };
    const { value, errors } = await capture(() => readWeights(client({ data: null, error }).source, "/dashboard"));
    assert.equal(value, null);
    assert.deepEqual(errors, [
      [
        {
          event: "weights.load_failed",
          route: "/dashboard",
          error: { name: "PostgrestError", message: "TypeError: fetch failed" },
        },
      ],
    ]);
  });

  void test("logs the HTTP status of a gateway error that carries only a message", async () => {
    const error = { message: "<html>Bad Gateway</html>" };
    const { value, errors } = await capture(() =>
      readWeights(client({ data: null, error, status: 502 }).source, "/dashboard"),
    );
    assert.equal(value, null);
    assert.deepEqual(errors, [
      [
        {
          event: "weights.load_failed",
          route: "/dashboard",
          status: 502,
          error: { name: "PostgrestError", message: "<html>Bad Gateway</html>" },
        },
      ],
    ]);
  });

  void test("logs the row count when the number of rows is wrong", async () => {
    const { value, errors } = await capture(() =>
      readWeights(client({ data: ROWS.slice(0, 5), error: null }).source, "/dashboard"),
    );
    assert.equal(value, null);
    assert.deepEqual(errors, [[{ event: "weights.invalid_rows", route: "/dashboard", rows: 5 }]]);
  });

  void test("logs invalid rows when a value is not numeric, without the value", async () => {
    const rows = ROWS.map((row) => (row.key === "major" ? { key: "major", value: "secret-not-a-number" } : row));
    const { value, errors } = await capture(() =>
      readWeights(client({ data: rows, error: null }).source, "/dashboard"),
    );
    assert.equal(value, null);
    assert.deepEqual(errors, [[{ event: "weights.invalid_rows", route: "/dashboard", rows: 6 }]]);
  });

  void test("returns null without logging or querying for a null client", async () => {
    const { value, errors } = await capture(() => readWeights(null, "/dashboard"));
    assert.equal(value, null);
    assert.deepEqual(errors, []);
  });
});
