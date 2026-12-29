export type Severity = "warning" | "minor" | "major" | "critical";
export type Weights = Record<Severity | "customer" | "service", number>;

export interface RankedTicket {
  rank: number;
  ticketId: string;
  severity: Severity;
  customers: number;
  services: number;
  points: { severity: number; customers: number; services: number };
  score: number;
}

export type ParseReason =
  | "empty_file"
  | "header_only"
  | "too_many_rows"
  | "wrong_separator"
  | "missing_column"
  | "extra_column"
  | "column_order"
  | "wrong_cell_count"
  | "empty_cell"
  | "duplicate_id"
  | "unknown_severity"
  | "invalid_count";

export interface ParseRejection {
  reason: ParseReason;
  /** Data lines in the file (header and trailing blank lines excluded). Safe to log. */
  rows: number;
  /** 1-based file line; the header is line 1. */
  line?: number;
  /** A fixed column name from the schema, never file content. */
  column?: string;
}

export type RankResult = { ok: true; tickets: RankedTicket[] } | { ok: false; rejection: ParseRejection };

export const MAX_ROWS = 1000;
export const MAX_BYTES = 1_048_576;

const SEVERITY_RANK: Record<Severity, number> = { warning: 0, minor: 1, major: 2, critical: 3 };
export const WEIGHT_KEYS = ["warning", "minor", "major", "critical", "customer", "service"] as const;
export type WeightKey = (typeof WEIGHT_KEYS)[number];
const COLUMNS = ["ticket_id", "severity", "number_of_customers", "number_of_services"] as const;
// Capped at 9 digits so a huge count can't overflow the score to Infinity.
const COUNT = /^\d{1,9}$/;

const isSeverity = (value: string): value is Severity => Object.hasOwn(SEVERITY_RANK, value);

const splitCells = (line: string) => line.split(",").map((cell) => cell.trim());

// A line that is one cell containing ";" or a tab was split on the wrong separator.
const hasWrongSeparator = (cells: string[]) => cells.length === 1 && /[;\t]/.test(cells[0]);

// Keys that do not apply are omitted, so rejections compare exactly with deepEqual.
const reject = (reason: ParseReason, rows: number, at: { line?: number; column?: string } = {}): RankResult => ({
  ok: false,
  rejection: { reason, rows, ...at },
});

export function parseWeights(rows: { key: string; value: unknown }[]): Weights | null {
  if (rows.length !== WEIGHT_KEYS.length) return null;
  const weights: Partial<Weights> = {};
  for (const { key, value } of rows) {
    const known = WEIGHT_KEYS.find((k) => k === key);
    if (!known || known in weights) return null;
    const num =
      typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
    if (!Number.isFinite(num)) return null;
    weights[known] = num;
  }
  return weights as Weights;
}

export function rankTickets(csv: string, weights: Weights): RankResult {
  const lines = (csv.charCodeAt(0) === 0xfeff ? csv.slice(1) : csv).split(/\r?\n/);
  while (lines.length > 0 && lines.at(-1)?.trim() === "") lines.pop();
  if (lines.length === 0) return reject("empty_file", 0);
  const header = splitCells(lines[0]);
  const rowCount = lines.length - 1;

  // The checks run in a fixed order, so the same bad file always gets the same reason.
  if (hasWrongSeparator(header)) return reject("wrong_separator", rowCount, { line: 1 });
  const missing = COLUMNS.find((name) => !header.includes(name));
  if (missing) return reject("missing_column", rowCount, { line: 1, column: missing });
  if (header.length > COLUMNS.length) return reject("extra_column", rowCount, { line: 1 });
  if (COLUMNS.some((name, i) => header[i] !== name)) return reject("column_order", rowCount, { line: 1 });
  if (rowCount === 0) return reject("header_only", rowCount);
  // Ahead of splitting any row, so an oversized file costs no per-row work.
  if (rowCount > MAX_ROWS) return reject("too_many_rows", rowCount);

  const seen = new Set<string>();
  const scored: (Omit<RankedTicket, "rank"> & { key: number })[] = [];
  for (const [index, cells] of lines.slice(1).map(splitCells).entries()) {
    const line = index + 2; // the header is line 1
    if (hasWrongSeparator(cells)) return reject("wrong_separator", rowCount, { line });
    if (cells.length !== COLUMNS.length) return reject("wrong_cell_count", rowCount, { line });
    const emptyAt = cells.indexOf("");
    if (emptyAt !== -1) return reject("empty_cell", rowCount, { line, column: COLUMNS[emptyAt] });
    const [ticketId, severity, customersRaw, servicesRaw] = cells as [string, string, string, string];
    if (seen.has(ticketId)) return reject("duplicate_id", rowCount, { line, column: "ticket_id" });
    if (!isSeverity(severity)) return reject("unknown_severity", rowCount, { line, column: "severity" });
    if (!COUNT.test(customersRaw)) return reject("invalid_count", rowCount, { line, column: "number_of_customers" });
    if (!COUNT.test(servicesRaw)) return reject("invalid_count", rowCount, { line, column: "number_of_services" });
    seen.add(ticketId);
    const customers = Number(customersRaw);
    const services = Number(servicesRaw);
    const points = {
      severity: weights[severity],
      customers: weights.customer * customers,
      services: weights.service * services,
    };
    // Same summation order as the formula, so the float score (and tie-breaking) is unchanged.
    const score = points.severity + points.customers + points.services;
    scored.push({ ticketId, severity, customers, services, points, score, key: Math.round(score * 1e9) });
  }

  scored.sort(
    (a, b) =>
      b.key - a.key ||
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      (a.ticketId < b.ticketId ? -1 : a.ticketId > b.ticketId ? 1 : 0),
  );
  return { ok: true, tickets: scored.map(({ key: _key, ...ticket }, i) => ({ rank: i + 1, ...ticket })) };
}
