import { useStore } from "../store/useStore";

/**
 * Sıkı tasarım seçili mi. Yalnızca öğelerin YERİ değişen bileşenler soruyor;
 * renk ve ölçü `compact.css`in işi.
 */
export const useCompact = () => useStore((s) => s.settings.appearance.design === "compact");
