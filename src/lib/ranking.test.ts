import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MAX_ROWS, parseWeights, rankTickets, type ParseReason, type Weights } from "./ranking.ts";

const HEADER = "ticket_id,severity,number_of_customers,number_of_services";
const W: Weights = { warning: 1, minor: 5, major: 10, critical: 15, customer: 3, service: 1 };

const csv = (...rows: string[]) => [HEADER, ...rows].join("\n");
// Keys that do not apply are left out, so deepEqual stays exact.
const rejected = (reason: ParseReason, rows: number, at: { line?: number; column?: string } = {}) => ({
  ok: false,
  rejection: { reason, rows, ...at },
});
const ids = (text: string, weights = W) => {
  const result = rankTickets(text, weights);
  assert.ok(result.ok);
  return result.tickets.map((t) => t.ticketId);
};

void describe("rankTickets", () => {
  void test("PRD example: major, 2 customers, 5 services scores 21", () => {
    const result = rankTickets(csv("T1,major,2,5"), W);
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
    });
  });

  void test("each point follows its own weight", () => {
    const weights: Weights = { warning: 0.1, minor: 0.3, major: 1.5, critical: 2, customer: 0.7, service: 0.2 };
    const result = rankTickets(csv("W,warning,3,4", "M,major,2,9"), weights);
    assert.ok(result.ok);
    for (const t of result.tickets) {
      assert.deepEqual(
        t.points,
        {
          severity: weights[t.severity],
          customers: weights.customer * t.customers,
          services: weights.service * t.services,
        },
        t.ticketId,
      );
    }
  });

  void test("customers column weighs more than services", () => {
    assert.deepEqual(ids(csv("T2,minor,0,1", "T1,minor,1,0")), ["T1", "T2"]);
  });

  void test("equal score goes to higher severity", () => {
    assert.deepEqual(ids(csv("M,major,0,5", "C,critical,0,0")), ["C", "M"]);
  });

  void test("float-equal scores still reach severity tie-break", () => {
    // W sums to 0.30000000000000004, N to 0.3; unrounded, W would win despite lower severity.
    const weights: Weights = { warning: 0.1, minor: 0.3, major: 1, critical: 2, customer: 0.1, service: 0.1 };
    assert.ok(0.1 + 0.1 + 0.1 > 0.3);
    assert.deepEqual(ids(csv("W,warning,1,1", "N,minor,0,0"), weights), ["N", "W"]);
  });

  void test("equal score and severity go to ticket_id ascending", () => {
    assert.deepEqual(ids(csv("b,minor,1,1", "a,minor,1,1", "B,minor,1,1")), ["B", "a", "b"]);
  });

  void test("ranks are 1..n", () => {
    const result = rankTickets(csv("A,minor,0,0", "B,minor,0,0", "C,major,0,0"), W);
    assert.ok(result.ok);
    assert.deepEqual(
      result.tickets.map((t) => t.rank),
      [1, 2, 3],
    );
  });

  void test("rejects invalid files", () => {
    const tooMany = Array.from({ length: MAX_ROWS + 1 }, (_, i) => `T${String(i)},minor,0,0`);
    const bad: [string, ReturnType<typeof rejected>][] = [
      ["", rejected("empty_file", 0)],
      [HEADER, rejected("header_only", 0)],
      [
        "ticket_id,severity,number_of_services,number_of_customers\nT1,minor,1,0",
        rejected("column_order", 1, { line: 1 }),
      ],
      [csv(...tooMany), rejected("too_many_rows", MAX_ROWS + 1)],
      [csv("T1,minor,0,0", "T1,major,0,0"), rejected("duplicate_id", 2, { line: 3, column: "ticket_id" })],
      [csv(",minor,0,0"), rejected("empty_cell", 1, { line: 2, column: "ticket_id" })],
      [csv("T1,urgent,0,0"), rejected("unknown_severity", 1, { line: 2, column: "severity" })],
      [csv("T1,Minor,0,0"), rejected("unknown_severity", 1, { line: 2, column: "severity" })],
      [csv("T1,minor,-1,0"), rejected("invalid_count", 1, { line: 2, column: "number_of_customers" })],
      [csv("T1,minor,1.5,0"), rejected("invalid_count", 1, { line: 2, column: "number_of_customers" })],
      [csv("T1,minor,,0"), rejected("empty_cell", 1, { line: 2, column: "number_of_customers" })],
      [csv("T1,minor,1234567890,0"), rejected("invalid_count", 1, { line: 2, column: "number_of_customers" })],
      [csv("T1,minor,0"), rejected("wrong_cell_count", 1, { line: 2 })],
      [csv("T1,minor,0,0,0"), rejected("wrong_cell_count", 1, { line: 2 })],
      [
        "ticket_id;severity;number_of_customers;number_of_services\nT1;minor;0;0",
        rejected("wrong_separator", 1, { line: 1 }),
      ],
    ];
    for (const [text, expected] of bad) assert.deepEqual(rankTickets(text, W), expected, JSON.stringify(text));
  });

  void test("every parse reason reports its line and column", () => {
    const cases: [string, ReturnType<typeof rejected>][] = [
      ["\n\n", rejected("empty_file", 0)],
      ["\uFEFF", rejected("empty_file", 0)],
      [`${HEADER}\n\n`, rejected("header_only", 0)],
      [
        csv(...Array.from({ length: MAX_ROWS + 1 }, (_, i) => `T${String(i)},minor,0,0`)),
        rejected("too_many_rows", 1001),
      ],
      [
        "ticket_id\tseverity\tnumber_of_customers\tnumber_of_services\nT1\tminor\t0\t0",
        rejected("wrong_separator", 1, { line: 1 }),
      ],
      [csv("T1\tminor\t0\t0"), rejected("wrong_separator", 1, { line: 2 })],
      [csv("T1;minor;0;0"), rejected("wrong_separator", 1, { line: 2 })],
      [
        "ticket_id,severity,number_of_customers\nT1,minor,0",
        rejected("missing_column", 1, { line: 1, column: "number_of_services" }),
      ],
      // The first missing name in schema order is reported, not the first one in the file.
      [
        "ticket_id,severity,customers,services\nT1,minor,0,0",
        rejected("missing_column", 1, { line: 1, column: "number_of_customers" }),
      ],
      [`${HEADER},note\nT1,minor,0,0,x`, rejected("extra_column", 1, { line: 1 })],
      [
        "severity,ticket_id,number_of_customers,number_of_services\nminor,T1,0,0",
        rejected("column_order", 1, { line: 1 }),
      ],
      [csv("T1,minor,0,0", "T2\tminor\t0\t0", "T3,minor,0,0"), rejected("wrong_separator", 3, { line: 3 })],
      [csv("T1,minor,0,0", "", "T3,minor,0,0"), rejected("wrong_cell_count", 3, { line: 3 })],
      [csv("T1,minor,0,"), rejected("empty_cell", 1, { line: 2, column: "number_of_services" })],
      [
        csv("T1,minor,0,0", "T2,minor,0,0", "T2,minor,0,0"),
        rejected("duplicate_id", 3, { line: 4, column: "ticket_id" }),
      ],
      [csv("T1,minor,0,x"), rejected("invalid_count", 1, { line: 2, column: "number_of_services" })],
    ];
    for (const [text, expected] of cases) assert.deepEqual(rankTickets(text, W), expected, JSON.stringify(text));
  });

  void test("checks run in a fixed order", () => {
    const tooMany = Array.from({ length: MAX_ROWS + 1 }, (_, i) => `T${String(i)},minor,0,0`);
    const swapped = "ticket_id,severity,number_of_services,number_of_customers";
    const cases: [string, ReturnType<typeof rejected>][] = [
      // A header problem beats a bad row.
      [`${swapped}\nT1,urgent,0,0`, rejected("column_order", 1, { line: 1 })],
      // A separator problem in the header beats a missing column.
      ["ticket_id;severity\nT1;minor", rejected("wrong_separator", 1, { line: 1 })],
      // A missing column beats extra cells.
      [
        "ticket_id,severity,number_of_customers,other,x\nT1,minor,0,0,0",
        rejected("missing_column", 1, { line: 1, column: "number_of_services" }),
      ],
      // Extra cells beat a wrong order.
      [`note,${HEADER}\nx,T1,minor,0,0`, rejected("extra_column", 1, { line: 1 })],
      // The row cap is checked before any row is read.
      [csv("T0,urgent,0,0", ...tooMany), rejected("too_many_rows", MAX_ROWS + 2)],
      // Cell count beats an empty cell.
      [csv("T1,minor,"), rejected("wrong_cell_count", 1, { line: 2 })],
      // An empty cell beats an invalid count, wherever the count is.
      [csv("T1,minor,,abc"), rejected("empty_cell", 1, { line: 2, column: "number_of_customers" })],
      [csv("T1,minor,abc,"), rejected("empty_cell", 1, { line: 2, column: "number_of_services" })],
      // A duplicate id beats an unknown severity.
      [csv("T1,minor,0,0", "T1,urgent,0,0"), rejected("duplicate_id", 2, { line: 3, column: "ticket_id" })],
      // An unknown severity beats an invalid count.
      [csv("T1,urgent,abc,0"), rejected("unknown_severity", 1, { line: 2, column: "severity" })],
      // Customers are checked before services.
      [csv("T1,minor,abc,abc"), rejected("invalid_count", 1, { line: 2, column: "number_of_customers" })],
    ];
    for (const [text, expected] of cases) assert.deepEqual(rankTickets(text, W), expected, JSON.stringify(text));
  });

  void test("the first problem in file order wins", () => {
    const text = csv("A,minor,0,0", "B,urgent,0,0", "C,minor,0,0", "D,minor,0,0", "E,minor,0,0", "F,,0,0");
    assert.deepEqual(rankTickets(text, W), rejected("unknown_severity", 6, { line: 3, column: "severity" }));
  });

  void test("line numbers survive BOM, CRLF and blank lines", () => {
    assert.deepEqual(
      rankTickets(`\uFEFF${HEADER}\r\nT1,minor,0,0\r\nT2,urgent,0,0\r\n`, W),
      rejected("unknown_severity", 2, { line: 3, column: "severity" }),
    );
    // A blank line mid-file is itself the first problem and keeps its own line number.
    assert.deepEqual(
      rankTickets(`\uFEFF${HEADER}\r\nT1,minor,0,0\r\n\r\nT2,urgent,0,0\r\n`, W),
      rejected("wrong_cell_count", 3, { line: 3 }),
    );
    // Trailing blank lines are not data lines.
    assert.deepEqual(
      rankTickets(`${HEADER}\nT1,urgent,0,0\n\n  \n`, W),
      rejected("unknown_severity", 1, { line: 2, column: "severity" }),
    );
  });

  void test("one invalid row after valid rows rejects the whole file", () => {
    const valid = ["V1,minor,0,0", "V2,major,1,1"];
    const bad: [string, ReturnType<typeof rejected>][] = [
      [csv(...valid, "T1,minor,0"), rejected("wrong_cell_count", 3, { line: 4 })],
      [csv(...valid, "T1,minor,0,0,0"), rejected("wrong_cell_count", 3, { line: 4 })],
      [csv(...valid, "T1,urgent,0,0"), rejected("unknown_severity", 3, { line: 4, column: "severity" })],
      [csv(...valid, "T1,minor,-1,0"), rejected("invalid_count", 3, { line: 4, column: "number_of_customers" })],
      [csv(...valid, "T1,minor,,0"), rejected("empty_cell", 3, { line: 4, column: "number_of_customers" })],
      [csv(...valid, ",minor,0,0"), rejected("empty_cell", 3, { line: 4, column: "ticket_id" })],
      [
        csv("A,minor,0,0", "B,urgent,0,0", "C,minor,0,0"),
        rejected("unknown_severity", 3, { line: 3, column: "severity" }),
      ],
      [csv("T1,minor,0,0\n\nT2,minor,0,0"), rejected("wrong_cell_count", 3, { line: 3 })],
    ];
    for (const [text, expected] of bad) assert.deepEqual(rankTickets(text, W), expected, JSON.stringify(text));
  });

  void test("rejects hostile counts and severities", () => {
    const count = rejected("invalid_count", 2, { line: 3, column: "number_of_customers" });
    const severity = rejected("unknown_severity", 2, { line: 3, column: "severity" });
    // [hostile cell text, row, expected rejection]
    const hostile: [string, string, ReturnType<typeof rejected>][] = [
      ["abc", "T1,minor,abc,0", count],
      ["+1", "T1,minor,+1,0", count],
      ["1e3", "T1,minor,1e3,0", count],
      ["0x10", "T1,minor,0x10,0", count],
      ["١", "T1,minor,١,0", count],
      ['"2"', 'T1,minor,"2",0', count],
      ["constructor", "T1,constructor,0,0", severity],
      ["__proto__", "T1,__proto__,0,0", severity],
      ["toString", "T1,toString,0,0", severity],
      ["hasOwnProperty", "T1,hasOwnProperty,0,0", severity],
      ['"major"', 'T1,"major",0,0', severity],
    ];
    for (const [value, row, expected] of hostile) {
      const text = csv("V1,minor,0,0", row);
      const result = rankTickets(text, W);
      assert.deepEqual(result, expected, JSON.stringify(text));
      // The rejection carries no file content.
      // Compared in its JSON-escaped form, or a quoted value could never match.
      assert.ok(!JSON.stringify(result).includes(JSON.stringify(value).slice(1, -1)), JSON.stringify(value));
    }
  });

  void test("customers and services map to their own weights", () => {
    const weights: Weights = { warning: 1, minor: 5, major: 10, critical: 15, customer: 4, service: 0.5 };
    const result = rankTickets(csv("T1,major,2,5"), weights);
    assert.ok(result.ok);
    // 10 + 4*2 + 0.5*5; swapped it would be 10 + 4*5 + 0.5*2 = 31.
    assert.deepEqual(result.tickets[0].points, { severity: 10, customers: 8, services: 2.5 });
    assert.equal(result.tickets[0].score, 20.5);
  });

  void test("accepts max rows", () => {
    const rows = Array.from({ length: MAX_ROWS }, (_, i) => `T${String(i)},minor,0,0`);
    assert.equal(ids(csv(...rows)).length, MAX_ROWS);
  });

  void test("accepts BOM, CRLF, trailing newline and padded cells", () => {
    const text = `\uFEFF${HEADER}\r\n T1 , major , 2 , 5 \r\nT2,minor,0,0\r\n\r\n`;
    const result = rankTickets(text, W);
    assert.ok(result.ok);
    assert.deepEqual(
      result.tickets.map((t) => [t.ticketId, t.score]),
      [
        ["T1", 21],
        ["T2", 5],
      ],
    );
  });

  void test("is deterministic and independent of row order", () => {
    const rows = ["A,minor,1,1", "B,major,0,5", "C,critical,0,0", "D,warning,3,2", "E,minor,1,1", "F,major,2,5"];
    const first = rankTickets(csv(...rows), W);
    assert.deepEqual(rankTickets(csv(...rows), W), first);
    assert.deepEqual(rankTickets(csv(...[...rows].reverse()), W), first);
    assert.deepEqual(rankTickets(csv(rows[3], rows[0], rows[5], rows[2], rows[4], rows[1]), W), first);
  });
});

void describe("parseWeights", () => {
  const rows = Object.entries(W).map(([key, value]) => ({ key, value }));

  void test("accepts six known keys with numbers or numeric strings", () => {
    assert.deepEqual(parseWeights(rows), W);
    assert.deepEqual(parseWeights(rows.map((r) => ({ key: r.key, value: String(r.value) }))), W);
  });

  void test("rejects missing, unknown, duplicate or non-finite rows", () => {
    assert.equal(parseWeights(rows.slice(1)), null);
    assert.equal(parseWeights([...rows.slice(1), { key: "urgent", value: 1 }]), null);
    assert.equal(parseWeights([...rows.slice(1), { key: "minor", value: 1 }]), null);
    assert.equal(parseWeights([...rows.slice(1), { key: "warning", value: Infinity }]), null);
    assert.equal(parseWeights([...rows.slice(1), { key: "warning", value: "abc" }]), null);
    assert.equal(parseWeights([...rows.slice(1), { key: "warning", value: null }]), null);
  });
});
