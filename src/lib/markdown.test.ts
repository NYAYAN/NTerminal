import { describe, expect, it } from "vitest";

import { parseBlocks, parseInline } from "./markdown";

describe("bloklar", () => {
  it("paragraf, başlık, madde, alıntı ve çizgi", () => {
    expect(
      parseBlocks("## Durum\nBir\niki\n\n- a\n  devamı\n  - b\n2. c\n\n> not\n> iki\n\n---\nson"),
    ).toEqual([
      { kind: "heading", lines: ["Durum"] },
      { kind: "text", lines: ["Bir", "iki"] },
      {
        kind: "list",
        items: [
          { mark: "•", depth: 0, text: "a\ndevamı" },
          { mark: "•", depth: 1, text: "b" },
          { mark: "2.", depth: 0, text: "c" },
        ],
      },
      { kind: "quote", lines: ["not", "iki"] },
      { kind: "rule" },
      { kind: "text", lines: ["son"] },
    ]);
  });

  it("kod bloğunun içi olduğu gibi; kapanmayan sona kadar", () => {
    expect(parseBlocks("```ts\n# a\n\n- b\n```\nson")).toEqual([
      { kind: "code", text: "# a\n\n- b" },
      { kind: "text", lines: ["son"] },
    ]);
    expect(parseBlocks("```\nyarım")).toEqual([{ kind: "code", text: "yarım" }]);
  });

  it("tablo; içinde | geçen düz satır tablo değil", () => {
    expect(parseBlocks("| A | B |\n|---|:-:|\n| 1 | 2 |\nson")).toEqual([
      { kind: "table", head: ["A", "B"], rows: [["1", "2"]] },
      { kind: "text", lines: ["son"] },
    ]);
    expect(parseBlocks("a | b\nc")).toEqual([{ kind: "text", lines: ["a | b", "c"] }]);
  });
});

describe("satır içi", () => {
  it("kalın, italik, kod ve bağlantı", () => {
    expect(parseInline("Bu **kalın**, *eğik* ve `a*b*`: [site](https://x.dev)")).toEqual([
      { kind: "text", text: "Bu " },
      { kind: "bold", text: "kalın" },
      { kind: "text", text: ", " },
      { kind: "italic", text: "eğik" },
      { kind: "text", text: " ve " },
      { kind: "code", text: "a*b*" },
      { kind: "text", text: ": " },
      { kind: "link", text: "site", url: "https://x.dev" },
    ]);
  });

  it("çarpma, alt çizgili ad ve kapanmayan işaret yazıldığı gibi", () => {
    for (const text of ["2 * 3 * 4", "dosya_adı_uzun", "**yarım", "a ` b"]) {
      expect(parseInline(text)).toEqual([{ kind: "text", text }]);
    }
  });

  it("web dışındaki adres bağlantı olmuyor", () => {
    expect(parseInline("[dosya](src/a.ts) [x](javascript:y)")).toEqual([
      { kind: "text", text: "dosya" },
      { kind: "text", text: " " },
      { kind: "text", text: "x" },
    ]);
  });
});
