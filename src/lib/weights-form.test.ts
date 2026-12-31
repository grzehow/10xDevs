import assert from "node:assert/strict";
import { describe, mock, test } from "node:test";
import { WEIGHT_KEYS } from "./ranking.ts";
import { parseWeightsForm, readWeightsForm } from "./weights-form.ts";

const DEFAULTS = { warning: "1", minor: "5", major: "10", critical: "15", customer: "3", service: "1" };

const form = (overrides: Record<string, string> = {}) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ ...DEFAULTS, ...overrides })) data.append(key, value);
  return data;
};

const errorFor = (value: string) => {
  const result = parseWeightsForm(form({ major: value }));
  assert.ok(!result.ok);
  assert.deepEqual(Object.keys(result.errors), ["major"]);
  return result.errors.major;
};

const INVALID = "Wpisz liczbę od 0 do 1000 z najwyżej dwoma miejscami po przecinku.";

void describe("parseWeightsForm", () => {
  void test("accepts the defaults unchanged", () => {
    assert.deepEqual(parseWeightsForm(form()), { ok: true, values: DEFAULTS });
  });

  void test("normalises comma and trims", () => {
    for (const [input, expected] of [
      ["2,5", "2.5"],
      ["2.5", "2.5"],
      [" 7,25 ", "7.25"],
      ["0", "0"],
      ["1000", "1000"],
      ["1000.00", "1000.00"],
      ["1000,00", "1000.00"],
      ["0,00", "0.00"],
      ["007", "007"],
      [" 2,5\t", "2.5"],
    ] as const) {
      const result = parseWeightsForm(form({ major: input }));
      assert.ok(result.ok, input);
      assert.equal(result.values.major, expected);
    }
  });

  void test("maps each field to its own key", () => {
    const result = parseWeightsForm(form({ customer: "3,5", service: "0,5" }));
    assert.ok(result.ok);
    assert.equal(result.values.customer, "3.5");
    assert.equal(result.values.service, "0.5");
  });

  void test("rejects above 1000", () => {
    assert.equal(errorFor("1000,01"), "Wartość nie może przekraczać 1000.");
    assert.equal(errorFor("1001"), "Wartość nie może przekraczać 1000.");
  });

  void test("rejects malformed numbers", () => {
    for (const input of ["-1", "1,234", "abc", "1e3", "1,", ",5", "1 000"]) {
      assert.equal(errorFor(input), INVALID, input);
    }
  });

  void test("rejects empty and blank", () => {
    assert.equal(errorFor(""), "Podaj wartość.");
    assert.equal(errorFor(" "), "Podaj wartość.");
  });

  void test("accepts ASCII digits only", () => {
    // Arabic-Indic and fullwidth digits would parse as numbers elsewhere; the form must not let them through.
    for (const input of ["٣", "１２", "2,٥"]) {
      assert.equal(errorFor(input), INVALID, input);
    }
  });

  void test("treats a file in a field as empty", () => {
    const data = form();
    data.set("major", new File(["2"], "weights.txt"));
    const result = parseWeightsForm(data);
    assert.ok(!result.ok);
    assert.equal(result.errors.major, "Podaj wartość.");
    assert.equal(result.raw.major, "");
  });

  void test("rejects a missing field and re-renders raw values", () => {
    const data = form({ major: "abc" });
    data.delete("service");
    const result = parseWeightsForm(data);
    assert.ok(!result.ok);
    assert.deepEqual(Object.keys(result.errors).sort(), ["major", "service"]);
    assert.deepEqual(Object.keys(result.raw), [...WEIGHT_KEYS]);
    assert.equal(result.raw.major, "abc");
    assert.equal(result.raw.service, "");
    assert.equal(result.raw.customer, "3");
  });
});

const post = (body: BodyInit, contentType?: string) =>
  new Request("http://localhost/admin/weights", {
    method: "POST",
    body,
    headers: contentType ? { "Content-Type": contentType } : {},
  });

const readWithWarnings = async (request: Request) => {
  const warn = mock.method(console, "warn", () => undefined);
  try {
    const result = await readWeightsForm(request, "admin");
    return { result, warns: warn.mock.calls.map((call) => call.arguments[0] as Record<string, unknown>) };
  } finally {
    warn.mock.restore();
  }
};

void describe("readWeightsForm", () => {
  void test("logs a body that cannot be read, without its content, and rejects it", async () => {
    const { result, warns } = await readWithWarnings(post("major=987.65", "text/plain"));
    assert.equal(result.ok, false);
    assert.equal(warns.length, 1);
    assert.equal(warns[0]?.event, "weights.form_unreadable");
    assert.equal(warns[0].route, "/admin/weights");
    assert.equal(warns[0].role, "admin");
    assert.ok(!JSON.stringify(warns).includes("987.65"));
  });

  void test("rejects a readable form with empty fields without logging", async () => {
    const { result, warns } = await readWithWarnings(post(new URLSearchParams({ major: "" })));
    assert.equal(result.ok, false);
    assert.deepEqual(warns, []);
  });

  void test("reads a valid form without logging", async () => {
    const { result, warns } = await readWithWarnings(post(new URLSearchParams(DEFAULTS)));
    assert.deepEqual(result, { ok: true, values: DEFAULTS });
    assert.deepEqual(warns, []);
  });
});
