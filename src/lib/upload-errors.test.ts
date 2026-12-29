import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { describeRejection, NOTHING_RANKED } from "./upload-errors.ts";
import type { Rejection } from "./upload.ts";

const HEADER = "ticket_id,severity,number_of_customers,number_of_services";
const LINE = 7;

// Keyed by every reason, so adding a reason without a case here fails type checking.
const CASES: Record<Rejection["reason"], Rejection> = {
  empty_file: { reason: "empty_file", rows: 0 },
  header_only: { reason: "header_only", rows: 0 },
  too_many_rows: { reason: "too_many_rows", rows: 1001 },
  wrong_separator: { reason: "wrong_separator", rows: 3, line: 1 },
  missing_column: { reason: "missing_column", rows: 3, line: 1, column: "number_of_services" },
  extra_column: { reason: "extra_column", rows: 3, line: 1 },
  column_order: { reason: "column_order", rows: 3, line: 1 },
  wrong_cell_count: { reason: "wrong_cell_count", rows: 9, line: LINE },
  empty_cell: { reason: "empty_cell", rows: 9, line: LINE, column: "severity" },
  duplicate_id: { reason: "duplicate_id", rows: 9, line: LINE, column: "ticket_id" },
  unknown_severity: { reason: "unknown_severity", rows: 9, line: LINE, column: "severity" },
  invalid_count: { reason: "invalid_count", rows: 9, line: LINE, column: "number_of_customers" },
  file_too_large: { reason: "file_too_large" },
  unreadable_upload: { reason: "unreadable_upload" },
};

const ROW_REASONS = ["wrong_cell_count", "empty_cell", "duplicate_id", "unknown_severity", "invalid_count"] as const;
const HEADER_REASONS = ["missing_column", "extra_column", "column_order"] as const;

void describe("describeRejection", () => {
  void test("gives every reason its own message, then says nothing was ranked", () => {
    for (const rejection of Object.values(CASES)) {
      const message = describeRejection(rejection);
      assert.ok(message.endsWith(NOTHING_RANKED), `${rejection.reason} lacks the whole-file sentence`);
      assert.ok(message.slice(0, -NOTHING_RANKED.length).trim().length > 0, `${rejection.reason} has no message`);
    }
  });

  void test("row reasons name the line and the column", () => {
    for (const reason of ROW_REASONS) {
      const rejection = CASES[reason];
      const message = describeRejection(rejection);
      assert.ok(message.includes(String(LINE)), `${reason} lacks the line`);
      if ("column" in rejection && rejection.column !== undefined) {
        assert.ok(message.includes(rejection.column), `${reason} lacks the column`);
      }
    }
  });

  void test("a separator problem in a row names the line, in the header it shows the expected header", () => {
    assert.ok(describeRejection({ reason: "wrong_separator", rows: 9, line: LINE }).includes(String(LINE)));
    assert.ok(describeRejection(CASES.wrong_separator).includes(HEADER));
  });

  void test("header reasons show the expected header", () => {
    for (const reason of [...HEADER_REASONS, "header_only"] as const) {
      assert.ok(describeRejection(CASES[reason]).includes(HEADER), `${reason} lacks the header`);
    }
  });

  void test("a missing column names the column", () => {
    // The expected header lists every column, so it is removed before looking for the name.
    assert.ok(describeRejection(CASES.missing_column).replace(HEADER, "").includes("number_of_services"));
  });

  void test("states the row and size limits", () => {
    assert.ok(describeRejection(CASES.too_many_rows).includes("1000"));
    assert.ok(describeRejection(CASES.file_too_large).includes("1 MiB"));
  });

  void test("is deterministic for the same rejection", () => {
    for (const rejection of Object.values(CASES)) {
      assert.equal(describeRejection(rejection), describeRejection({ ...rejection }));
    }
  });
});
