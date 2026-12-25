/**
 * AI araçlarının yanıtlarında geçen Markdown'ın küçük bir alt kümesi.
 *
 * Sonuç HTML değil VERİ: metin güvenilmez, React onu metin olarak çiziyor.
 * Tanınmayan her şey yazıldığı gibi kalıyor.
 */

export type Inline =
  | { kind: "text" | "code" | "bold" | "italic"; text: string }
  | { kind: "link"; text: string; url: string };

export type Block =
  | { kind: "text" | "heading" | "quote"; lines: string[] }
  | { kind: "code"; text: string }
  | { kind: "list"; items: { mark: string; depth: number; text: string }[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "rule" };

const FENCE = /^\s*(`{3,}|~{3,})/;
const ITEM = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
const HEADING = /^#{1,6}\s+(.*?)\s*#*$/;
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s*>\s?(.*)$/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

export function parseBlocks(source: string): Block[] {
  const lines = source.split("\n");
  const out: Block[] = [];
  /** Aynı türden art arda satırlar tek blokta; boş satır bloğu bitiriyor. */
  let open: Block | null = null;
  const add = (block: Block) => {
    out.push(block);
    open = block;
  };

  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at];
    const last = open as Block | null;
    const fence = FENCE.exec(line)?.[1];
    if (fence) {
      const body: string[] = [];
      // Kapanmayan blok (kesilmiş mesaj) sona kadar kod.
      while (++at < lines.length && !lines[at].trim().startsWith(fence)) body.push(lines[at]);
      out.push({ kind: "code", text: body.join("\n") });
      open = null;
      continue;
    }
    if (!line.trim()) {
      open = null;
      continue;
    }
    if (RULE.test(line)) {
      out.push({ kind: "rule" });
      open = null;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      out.push({ kind: "heading", lines: [heading[1]] });
      open = null;
      continue;
    }
    const divider = lines[at + 1] ?? "";
    if (line.includes("|") && divider.includes("|") && DIVIDER.test(divider)) {
      const rows: string[][] = [];
      const head = cells(line);
      at += 1;
      while (lines[at + 1]?.includes("|")) rows.push(cells(lines[(at += 1)]));
      out.push({ kind: "table", head, rows });
      open = null;
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      const [, indent, sign, text] = item;
      const depth = Math.min(3, Math.floor(indent.replace(/\t/g, "  ").length / 2));
      const entry = { mark: /\d/.test(sign) ? sign : "•", depth, text };
      if (last?.kind === "list") last.items.push(entry);
      else add({ kind: "list", items: [entry] });
      continue;
    }
    const quote = QUOTE.exec(line);
    if (quote) {
      if (last?.kind === "quote") last.lines.push(quote[1]);
      else add({ kind: "quote", lines: [quote[1]] });
      continue;
    }
    // Girintili devam satırı maddenin parçası.
    if (last?.kind === "list" && /^\s/.test(line)) {
      last.items[last.items.length - 1].text += `\n${line.trim()}`;
    } else if (last?.kind === "text") last.lines.push(line);
    else add({ kind: "text", lines: [line] });
  }
  return out;
}

/* Yıldızın içi boşlukla başlayıp bitmiyor: "2 * 3 * 4" italik değil. Alt çizgi
   hiç tanınmıyor: `dosya_adı_uzun` gibi adlar bozulurdu. */
const INLINE =
  /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*(?=\S)([\s\S]*?\S)\*\*|\*(?=[^\s*])([^*\n]*[^\s*])\*(?!\w)|\[([^\]\n]+)\]\(([^()\s]+)\)/g;

export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  let from = 0;
  const plain = (to: number) => {
    if (to > from) out.push({ kind: "text", text: source.slice(from, to) });
  };
  for (const match of source.matchAll(INLINE)) {
    const [whole, , code, bold, italic, label, url] = match;
    plain(match.index);
    from = match.index + whole.length;
    if (code !== undefined) out.push({ kind: "code", text: code.trim() || code });
    else if (bold !== undefined) out.push({ kind: "bold", text: bold });
    else if (italic !== undefined) out.push({ kind: "italic", text: italic });
    // Yalnızca web adresi açılıyor; dosya yolu gibi bağlantılar adıyla kalıyor.
    else if (/^https?:\/\//i.test(url)) out.push({ kind: "link", text: label, url });
    else out.push({ kind: "text", text: label });
  }
  plain(source.length);
  return out;
}
