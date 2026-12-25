import { Terminal } from "@xterm/xterm";
import { expect, it } from "vitest";

import { outputTail } from "./outputTail";

/** Portlar sayfasındaki "Son çıktı": sekmenin son satırları, ekrandaki renkleriyle. */

const ESC = "\u001b[";

async function screen(text: string, options: { cols?: number; rows?: number } = {}) {
  const term = new Terminal({
    cols: options.cols ?? 40,
    rows: options.rows ?? 6,
    allowProposedApi: true,
    theme: { red: "#aa0000", brightRed: "#ff0000" },
  });
  await new Promise<void>((resolve) => term.write(text, resolve));
  return term;
}

const texts = (term: Terminal, from: number, to: number, count = 8) =>
  outputTail(term as never, { from, to }, count).map((runs) => runs.map((r) => r.text).join(""));

it("son dolu satırlar; aralığın dışına, istemin satırına çıkılmıyor", async () => {
  const term = await screen("PS> dev\r\nbir\r\n\r\niki\r\nuc\r\nPS> ");
  expect(texts(term, 1, 4)).toEqual(["bir", "", "iki", "uc"]);
  expect(texts(term, 1, 4, 3)).toEqual(["iki", "uc"]);
  expect(texts(term, 5, 4)).toEqual([]);
});

/** Kaydırılmış terminalde satır numaraları tamponun başından. */
it("ekrandan kayan satırlar da okunuyor", async () => {
  const lines = Array.from({ length: 30 }, (_, n) => `satir ${n}`);
  const term = await screen(lines.join("\r\n"));
  expect(texts(term, 0, 29, 2)).toEqual(["satir 28", "satir 29"]);
});

it("renkler: tema paleti, 256'lık palet, tam renk; kalın yazı parlak", async () => {
  const term = await screen(
    `${ESC}31mhata${ESC}1m kalın${ESC}0m düz ${ESC}38;5;208mturuncu${ESC}38;5;240mgri${ESC}38;2;1;2;3mtam`,
  );
  const [runs] = outputTail(term as never, { from: 0, to: 0 }, 1);
  expect(runs.map((run) => [run.text, run.color, run.bold])).toEqual([
    ["hata", "#aa0000", false],
    [" kalın", "#ff0000", true],
    [" düz ", null, false],
    ["turuncu", "rgb(255, 135, 0)", false],
    ["gri", "rgb(88, 88, 88)", false],
    ["tam", "#010203", false],
  ]);
});

it("geniş karakterin ikinci hücresi boşluk olarak çıkmıyor", async () => {
  const term = await screen("ok 🔥 你好 son");
  expect(texts(term, 0, 0)).toEqual(["ok 🔥 你好 son"]);
});

/** `docker compose` izleme görünümü: kendi ekranı var, satır numaraları öteki ekranın. */
it("tam ekran programda bütün ekrana bakılıyor", async () => {
  const term = await screen(`eski\r\n${ESC}?1049h${ESC}Hizleme\r\nweb ayakta`);
  expect(texts(term, 1, 1)).toEqual(["izleme", "web ayakta"]);
});
