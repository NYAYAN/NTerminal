import { CloseIcon } from "./Icons";
import { useCompact } from "./useCompact";

/** Kapatma düğmesinin çarpısı: Sıkı'da simge, öbür tasarımlarda karakter. */
export function CloseMark({ size = 12, text = "×" }: { size?: number; text?: string }) {
  return useCompact() ? <CloseIcon size={size} /> : text;
}
