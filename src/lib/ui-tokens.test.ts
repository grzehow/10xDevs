import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

// Guard for the UI rule in AGENTS.md: the home page takes its colours from the tokens in src/styles/global.css.

const PREFIX =
  "bg|text|decoration|border(?:-[trblxyse])?|outline|ring(?:-offset)?|inset-ring|shadow|inset-shadow|drop-shadow|" +
  "text-shadow|accent|caret|fill|stroke|from|via|to|divide|placeholder";
const PALETTE =
  "slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|" +
  "blue|indigo|violet|purple|fuchsia|pink|rose";

const RULES = [
  // A variant ("hover:") or "!" may precede the class, and an opacity suffix ("/50") may follow it.
  new RegExp(String.raw`(?<![\w-])(?:${PREFIX})-(?:(?:${PALETTE})-\d{2,3}|white|black)(?:/[\w.[\]%]+)?(?![\w-])`, "g"),
  /(?<![\w-])(?:rgba?|hsla?|hwb|oklab|oklch|lab|lch|color|color-mix)\(/gi,
  // Not after "&", so that numeric HTML entities such as &#8230; pass.
  /(?<![&\w])#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])/gi,
  // Inside square brackets: "p-[13px]", "w-[calc(100%-2rem)]", "[margin:3px]".
  /\[[^\]\s]*\d(?:px|rem)(?![a-z])[^\]\s]*\]/g,
];

// A reference to an element id can spell a hex value ("#add"), so these are removed before the scan.
const ID_REFERENCE = /(?:href=["']|url\(["']?|querySelector(?:All)?(?:<\w+>)?\(["'])#[\w-]+/g;

function literalValues(source: string): string[] {
  const scanned = source.replace(ID_REFERENCE, "");
  return RULES.flatMap((rule) => scanned.match(rule) ?? []);
}

void describe("UI tokens", () => {
  void test("the home page has no literal colours or arbitrary sizes", () => {
    const source = readFileSync(new URL("../pages/index.astro", import.meta.url), "utf8");
    assert.deepEqual(literalValues(source), []);
  });

  void test("the guard finds literal values", () => {
    const samples = [
      "text-white",
      "bg-blue-900",
      "hover:bg-purple-500/20",
      "border-t-white/10",
      "dark:focus-visible:ring-red-400",
      "color: #fff",
      "bg-[#0a0e1a]",
      "rgba(0, 0, 0, 0.5)",
      "oklch(0.5 0 0)",
      "ring-[3px]",
      "w-[calc(100%-2rem)]",
    ];
    for (const sample of samples) {
      assert.notDeepEqual(literalValues(`<div class="${sample}">`), [], sample);
    }
  });

  void test("the guard passes tokens, HTML entities and ids", () => {
    const samples = [
      '<p class="text-muted-foreground bg-card hover:bg-primary/90 text-sm ring-3">',
      '<summary class="[&::-webkit-details-marker]:hidden">',
      "&#8230; &#x2026; &#160;",
      '<a href="#add">',
      'document.querySelector("#face")',
      '<div id="file-hint" aria-describedby="file-hint">',
    ];
    for (const sample of samples) {
      assert.deepEqual(literalValues(sample), [], sample);
    }
  });
});
