import { MAX_BYTES, MAX_ROWS } from "./ranking.ts";
import type { Rejection } from "./upload.ts";

const HEADER = "ticket_id,severity,number_of_customers,number_of_services";
export const NOTHING_RANKED = "Plik został odrzucony w całości, żadne zgłoszenie nie zostało uszeregowane.";

interface At {
  line?: number | undefined;
  column?: string | undefined;
}

const rowPrefix = ({ line }: At) => (line === undefined ? "" : `Wiersz ${line}: `);
const columnName = ({ column }: At) => (column === undefined ? "" : ` ${column}`);

// A Record keyed by every reason, so a new reason that has no message fails type checking.
const MESSAGES: Record<Rejection["reason"], (at: At) => string> = {
  empty_file: () => "Plik jest pusty.",
  header_only: () => `Plik zawiera tylko nagłówek, brakuje wierszy ze zgłoszeniami. Oczekiwany nagłówek: ${HEADER}.`,
  too_many_rows: () => `Plik ma za dużo wierszy, maksymalnie można wgrać ${MAX_ROWS} zgłoszeń.`,
  // Line 1 is the header; a later line is a data row.
  wrong_separator: (at) =>
    at.line === 1
      ? `Wiersz 1 (nagłówek): kolumny muszą być rozdzielone przecinkami. Oczekiwany nagłówek: ${HEADER}.`
      : `${rowPrefix(at)}wartości muszą być rozdzielone przecinkami.`,
  missing_column: (at) => `Wiersz 1 (nagłówek): brakuje kolumny${columnName(at)}. Oczekiwany nagłówek: ${HEADER}.`,
  extra_column: () => `Wiersz 1 (nagłówek): jest za dużo kolumn. Oczekiwany nagłówek: ${HEADER}.`,
  column_order: () => `Wiersz 1 (nagłówek): kolumny są w złej kolejności. Oczekiwany nagłówek: ${HEADER}.`,
  wrong_cell_count: (at) => `${rowPrefix(at)}nieprawidłowa liczba wartości, w każdym wierszu muszą być cztery.`,
  empty_cell: (at) => `${rowPrefix(at)}puste pole w kolumnie${columnName(at)}.`,
  duplicate_id: (at) => `${rowPrefix(at)}identyfikator w kolumnie${columnName(at)} już wystąpił wcześniej w pliku.`,
  unknown_severity: (at) =>
    `${rowPrefix(at)}nieznana wartość w kolumnie${columnName(at)}. Dozwolone: warning, minor, major, critical.`,
  invalid_count: (at) =>
    `${rowPrefix(at)}nieprawidłowa wartość w kolumnie${columnName(at)}, oczekiwana jest liczba całkowita od 0 (do 9 cyfr).`,
  file_too_large: () => `Plik jest za duży, maksymalny rozmiar to ${MAX_BYTES / 1_048_576} MiB.`,
  unreadable_upload: () => "Nie udało się odczytać przesłanego pliku. Wybierz plik CSV i spróbuj ponownie.",
};

/** The Polish message for a rejected file. It sees only the reason, line and column, never a cell value or ticket id. */
export function describeRejection(rejection: Rejection): string {
  const at: At = "line" in rejection ? { line: rejection.line, column: rejection.column } : {};
  return `${MESSAGES[rejection.reason](at)} ${NOTHING_RANKED}`;
}
