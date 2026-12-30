import type { WeightKey } from "./ranking.ts";

/** The names of the six weights, shared by the weights screen and the history screen. */
export const WEIGHT_LABELS: Record<WeightKey, string> = {
  warning: "Waga: ostrzeżenie (warning)",
  minor: "Waga: drobna (minor)",
  major: "Waga: poważna (major)",
  critical: "Waga: krytyczna (critical)",
  customer: "Mnożnik za każdego klienta",
  service: "Mnożnik za każdą usługę",
};
