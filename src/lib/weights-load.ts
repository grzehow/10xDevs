import { logError } from "./log.ts";
import { parseWeights, type Weights } from "./ranking.ts";

/** The slice of SupabaseClient that `readWeights` needs, so it can be unit-tested with a stub. */
export interface WeightsSource {
  from(table: string): {
    select(
      columns: string,
    ): PromiseLike<{ data: { key: string; value: unknown }[] | null; error: unknown; status?: number }>;
  };
}

/**
 * Read the six scoring weights. Returns `null` when they cannot be used and says why in the log: a failed query
 * (`weights.load_failed`) or a result `parseWeights` rejects (`weights.invalid_rows`). A `null` client is already
 * logged by `createClient`, so it stays silent here.
 */
export async function readWeights(supabase: WeightsSource | null, route: string): Promise<Weights | null> {
  if (!supabase) return null;

  const { data, error, status } = await supabase.from("scoring_weights").select("key, value");
  if (error) {
    // The HTTP status lives on the result, not on a gateway's `{ message }` error, so pass it alongside.
    logError("weights.load_failed", { route, status }, error);
    return null;
  }

  const weights = data ? parseWeights(data) : null;
  if (!weights) logError("weights.invalid_rows", { route, rows: data?.length ?? 0 });
  return weights;
}
