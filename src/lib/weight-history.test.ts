import assert from "node:assert/strict";
import { describe, mock, test } from "node:test";
import { accountLabel, formatChangeTime, readWeightHistory, type WeightHistorySource } from "./weight-history.ts";

type Result = Awaited<ReturnType<ReturnType<WeightHistorySource["from"]>["select"]>>;

type Row = NonNullable<Result["data"]>[number];

const client = (result: Result) => {
  const calls: unknown[][] = [];
  const query: ReturnType<ReturnType<WeightHistorySource["from"]>["select"]> = {
    order: (column, options) => {
      calls.push(["order", column, options]);
      return query;
    },
    limit: (count) => {
      calls.push(["limit", count]);
      return query;
    },
    then: (onFulfilled, onRejected) => Promise.resolve(result).then(onFulfilled, onRejected),
  };
  const source: WeightHistorySource = {
    from: (table) => ({
      select: (columns) => {
        calls.push(["select", table, columns]);
        return query;
      },
    }),
  };
  return { calls, source };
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

const row = (key: string, changedAt: string, account = "admin"): Row => ({
  key,
  old_value: "1.00",
  new_value: 2.5,
  account,
  changed_at: changedAt,
});

/** `count` one-row saves, newest first. */
const saves = (count: number) =>
  Array.from({ length: count }, (_, i) => row("service", new Date(Date.UTC(2026, 0, 1, 0, count - i)).toISOString()));

const read = (rows: Row[]) => readWeightHistory(client({ data: rows, error: null }).source, "/admin/history");

const NEWER = "2026-12-30T10:00:00.000002+00:00";
const OLDER = "2026-12-30T10:00:00.000001+00:00";

void describe("readWeightHistory", () => {
  void test("asks for the newest rows, enough to see a 51st save", async () => {
    const stub = client({ data: [], error: null });
    const { value, errors } = await capture(() => readWeightHistory(stub.source, "/admin/history"));
    assert.deepEqual(value, { saves: [], hasOlder: false });
    assert.deepEqual(stub.calls, [
      ["select", "scoring_weight_changes", "key, old_value, new_value, account, changed_at"],
      ["order", "changed_at", { ascending: false }],
      ["order", "id", { ascending: false }],
      ["limit", 306],
    ]);
    assert.deepEqual(errors, []);
  });

  void test("shows the rows of one save as one entry, in the order of the weights", async () => {
    const history = await read([row("service", NEWER), row("warning", NEWER), row("customer", NEWER)]);
    assert.deepEqual(history?.saves, [
      {
        changedAt: NEWER,
        account: "admin",
        changes: [
          { key: "warning", oldValue: 1, newValue: 2.5 },
          { key: "customer", oldValue: 1, newValue: 2.5 },
          { key: "service", oldValue: 1, newValue: 2.5 },
        ],
      },
    ]);
  });

  void test("keeps saves apart by time and by account, newest first", async () => {
    const history = await read([row("major", NEWER), row("minor", OLDER), row("major", OLDER, "postgres")]);
    assert.deepEqual(
      history?.saves.map((save) => [save.changedAt, save.account, save.changes.map((change) => change.key)]),
      [
        [NEWER, "admin", ["major"]],
        [OLDER, "admin", ["minor"]],
        [OLDER, "postgres", ["major"]],
      ],
    );
  });

  void test("shows exactly 50 saves without claiming older ones", async () => {
    const history = await read(saves(50));
    assert.equal(history?.saves.length, 50);
    assert.equal(history.hasOlder, false);
  });

  void test("drops the 51st save and says there are older ones", async () => {
    const rows = saves(51);
    const history = await read(rows);
    assert.equal(history?.saves.length, 50);
    assert.equal(history.saves[0]?.changedAt, rows[0]?.changed_at);
    assert.equal(history.saves[49]?.changedAt, rows[49]?.changed_at);
    assert.equal(history.hasOlder, true);
  });

  void test("logs a query error with its code and status and returns null", async () => {
    const error = { message: "permission denied", details: "d", hint: "", code: "42501" };
    const { value, errors } = await capture(() =>
      readWeightHistory(client({ data: null, error, status: 403 }).source, "/admin/history"),
    );
    assert.equal(value, null);
    assert.deepEqual(errors, [
      [
        {
          event: "weights.history_load_failed",
          route: "/admin/history",
          status: 403,
          error: { name: "PostgrestError", code: "42501" },
        },
      ],
    ]);
  });

  const good = row("major", NEWER);
  const invalid = [
    ["an unknown key", { ...good, key: "secret-key" }],
    ["a non-numeric old value", { ...good, old_value: "secret-value" }],
    ["an empty new value", { ...good, new_value: "" }],
    ["a missing account", { ...good, account: null }],
    ["an unreadable time", { ...good, changed_at: "secret-time" }],
  ] as const;

  for (const [name, bad] of invalid) {
    void test(`logs only the row count for ${name} and returns null`, async () => {
      const { value, errors } = await capture(() => read([good, bad]));
      assert.equal(value, null);
      assert.deepEqual(errors, [[{ event: "weights.history_invalid_rows", route: "/admin/history", rows: 2 }]]);
    });
  }

  void test("returns null without logging for a null client", async () => {
    const { value, errors } = await capture(() => readWeightHistory(null, "/admin/history"));
    assert.equal(value, null);
    assert.deepEqual(errors, []);
  });
});

void describe("accountLabel", () => {
  void test("names the admin account", () => {
    assert.equal(accountLabel("admin"), "Konto administracyjne");
  });

  void test("marks any other account as a direct database change", () => {
    assert.equal(accountLabel("postgres"), "Zmiana bezpośrednio w bazie");
  });
});

void describe("formatChangeTime", () => {
  void test("shows Polish winter time", () => {
    assert.equal(formatChangeTime("2026-12-30T23:30:05+00:00"), "31.12.2026, 00:30:05");
  });

  void test("shows Polish summer time", () => {
    assert.equal(formatChangeTime("2026-07-01T12:00:00+00:00"), "01.07.2026, 14:00:00");
  });
});
