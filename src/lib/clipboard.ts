import { api } from "./ipc";
import { platform } from "./platform";

/** Metni panoya yazar. Rust yazıyor; Linux'ta tarayıcı (gerekçe `platform.rs`, `copy_text`). */
export function copyText(text: string): Promise<void> {
  return platform() === "linux" ? navigator.clipboard.writeText(text) : api.clipboardWriteText(text);
}

/**
 * Panelde seçili satırın kopyalanması.
 *
 * BİLDİRİLEN: "favoriler sekmesinde birden fazla kez kopyalama yapınca her zaman
 * ilk kopyalamayı veriyor." Kopyalama tuşu yalnızca terminalin seçimini
 * biliyordu: favori tıklansa da önceden seçilen metin yeniden kopyalanıyordu.
 * Panel satırı seçiliyken buraya kaydoluyor, tuş önce buraya soruyor (`App`).
 */
let selected: (() => void) | null = null;

/** Panel kaydolur; dönen işlev kaydı siler (başkası kaydolduysa dokunmaz). */
export function provideRowCopy(copy: () => void): () => void {
  selected = copy;
  return () => {
    if (selected === copy) selected = null;
  };
}

/** Seçili satırı kopyalar; seçili satır yoksa `false`. */
export function copySelectedRow(): boolean {
  selected?.();
  return selected !== null;
}
