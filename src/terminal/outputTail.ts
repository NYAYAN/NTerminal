import type { IBufferCell, ITheme, Terminal } from "@xterm/xterm";

/** Aynı biçimdeki ardışık karakterler. */
export interface OutputRun {
  text: string;
  /** Rengi yoksa terminalin yazı rengi. */
  color: string | null;
  bold: boolean;
  dim: boolean;
}

/**
 * Verilen aralığın son dolu satırları, ekrandaki renkleriyle.
 *
 * Tam ekran programın kendi ekranı var (`docker compose` izleme görünümü):
 * aralık öteki ekranın satır numaralarıyla, orada bütün ekrana bakılıyor.
 */
export function outputTail(
  term: Terminal,
  range: { from: number; to: number },
  count: number,
): OutputRun[][] {
  const buffer = term.buffer.active;
  const full = buffer.type === "alternate";
  const first = full ? 0 : range.from;
  const blank = (y: number) => !buffer.getLine(y)?.translateToString(true).trim();
  let end = full ? buffer.length - 1 : range.to;
  while (end >= first && blank(end)) end--;
  let start = Math.max(first, end - count + 1);
  while (start < end && blank(start)) start++;
  const cell = buffer.getNullCell();
  return Array.from({ length: end - start + 1 }, (_, at) => runsAt(term, start + at, cell));
}

function runsAt(term: Terminal, y: number, cell: IBufferCell): OutputRun[] {
  const line = term.buffer.active.getLine(y);
  const width = line?.translateToString(true).length ?? 0;
  const runs: OutputRun[] = [];
  let read = 0;
  for (let x = 0; read < width && line?.getCell(x, cell); x++) {
    // Geniş karakterin ikinci hücresi.
    if (cell.getWidth() === 0) continue;
    const text = cell.getChars() || " ";
    read += text.length;
    const color = colorOf(cell, term);
    const bold = !!cell.isBold();
    const dim = !!cell.isDim();
    const last = runs.at(-1);
    if (last?.color === color && last.bold === bold && last.dim === dim) last.text += text;
    else runs.push({ text, color, bold, dim });
  }
  return runs;
}

const ANSI = [
  ...(["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const),
  ...(["brightBlack", "brightRed", "brightGreen", "brightYellow"] as const),
  ...(["brightBlue", "brightMagenta", "brightCyan", "brightWhite"] as const),
] satisfies (keyof ITheme)[];

function colorOf(cell: IBufferCell, term: Terminal): string | null {
  const value = cell.getFgColor();
  if (cell.isFgRGB()) return `#${value.toString(16).padStart(6, "0")}`;
  if (!cell.isFgPalette()) return null;
  if (value < 16) {
    // xterm kalın yazıyı parlak renkle çiziyor (`drawBoldTextInBrightColors`).
    const name = ANSI[value < 8 && cell.isBold() ? value + 8 : value];
    return term.options.theme?.[name] ?? null;
  }
  if (value >= 232) {
    const level = 8 + (value - 232) * 10;
    return `rgb(${level}, ${level}, ${level})`;
  }
  const at = value - 16;
  const level = (step: number) => (step === 0 ? 0 : 55 + step * 40);
  return `rgb(${level(Math.floor(at / 36))}, ${level(Math.floor(at / 6) % 6)}, ${level(at % 6)})`;
}
