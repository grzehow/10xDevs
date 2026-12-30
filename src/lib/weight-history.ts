import { logError } from "./log.ts";
import { WEIGHT_KEYS, type WeightKey } from "./ranking.ts";

export const MAX_SAVES = 50;
/** One row more than 50 full saves can hold (50 * 6), so a 51st save is always seen. */
export const ROW_LIMIT = (MAX_SAVES + 1) * WEIGHT_KEYS.length;

interface HistoryRow {
  key: string;
  old_value: unknown;
  new_value: unknown;
  account: unknown;
  changed_at: string;
}

interface HistoryQuery extends PromiseLike<{ data: HistoryRow[] | null; error: unknown; status?: number }> {
  order(column: string, options: { ascending: boolean }): HistoryQuery;
  limit(count: number): HistoryQuery;
}

/** The slice of SupabaseClient that `readWeightHistory` needs, so it can be unit-tested with a stub. */
export interface WeightHistorySource {
  from(table: string): { select(columns: string): HistoryQuery };
}

export interface WeightChange {
  key: WeightKey;
  oldValue: number;
  newValue: number;
}

/** The changes written by one save: they share a timestamp and an account. */
export interface WeightSave {
  changedAt: string;
  account: string;
  changes: WeightChange[];
}

export interface WeightHistory {
  saves: WeightSave[];
  hasOlder: boolean;
}

const toNumber = (value: unknown) => {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

/** Group rows, already ordered newest first, into saves. Returns `null` if any row cannot be shown. */
function groupSaves(rows: HistoryRow[]): WeightSave[] | null {
  const saves = new Map<string, WeightSave>();
  for (const row of rows) {
    const key = WEIGHT_KEYS.find((k) => k === row.key);
    const oldValue = toNumber(row.old_value);
    const newValue = toNumber(row.new_value);
    const { account, changed_at: changedAt } = row;
    if (!key || oldValue === null || newValue === null) return null;
    if (typeof account !== "string" || Number.isNaN(Date.parse(changedAt))) return null;

    const id = `${changedAt}|${account}`;
    let save = saves.get(id);
    if (!save) {
      save = { changedAt, account, changes: [] };
      saves.set(id, save);
    }
    save.changes.push({ key, oldValue, newValue });
  }

  for (const save of saves.values()) {
    save.changes.sort((a, b) => WEIGHT_KEYS.indexOf(a.key) - WEIGHT_KEYS.indexOf(b.key));
  }
  return [...saves.values()];
}

/**
 * Read the newest weight saves. Returns `null` when the history cannot be shown and says why in the log: a failed
 * query (`weights.history_load_failed`) or a row that makes no sense (`weights.history_invalid_rows`). A `null` client
 * is already logged by `createClient`, so it stays silent here.
 */
export async function readWeightHistory(
  supabase: WeightHistorySource | null,
  route: string,
): Promise<WeightHistory | null> {
  if (!supabase) return null;

  const { data, error, status } = await supabase
    .from("scoring_weight_changes")
    .select("key, old_value, new_value, account, changed_at")
    .order("changed_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(ROW_LIMIT);
  if (error) {
    logError("weights.history_load_failed", { route, status }, error);
    return null;
  }

  const saves = data ? groupSaves(data) : null;
  if (!saves) {
    logError("weights.history_invalid_rows", { route, rows: data?.length ?? 0 });
    return null;
  }
  return { saves: saves.slice(0, MAX_SAVES), hasOlder: saves.length > MAX_SAVES };
}

/** History records an account, never a person. Anything but the app's admin role was written outside the app. */
export const accountLabel = (account: string) =>
  account === "admin" ? "Konto administracyjne" : "Zmiana bezpośrednio w bazie";

// The Workers runtime is on UTC, so the zone has to be named.
const timeFormat = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "Europe/Warsaw",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export const formatChangeTime = (changedAt: string) => timeFormat.format(new Date(changedAt));
