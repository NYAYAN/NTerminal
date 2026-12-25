import { useStore } from "../store/useStore";

/**
 * Odağı çalışılan yere verir: uygulamanın komut kutusu açıksa oraya, değilse
 * terminale. Bir düğmede kalan odakta yazılan hiçbir yere gitmiyor.
 */
export function focusWorkArea() {
  const box = document.querySelector<HTMLTextAreaElement>(".command-input textarea");
  if (box && !box.disabled) {
    box.focus();
    return;
  }
  useStore.getState().activeSession()?.focus();
}

/** Tam sayfanın arama kutusu. */
export function focusPageSearch() {
  document.querySelector<HTMLInputElement>(".page-bar input")?.focus();
}
