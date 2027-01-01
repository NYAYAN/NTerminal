/** Kenar çubuğunun genişlik sınırları (px), dört tasarımda da aynı. */
export const SIDEBAR_WIDTH = { min: 170, max: 480 };

/**
 * Soldaki sütunun sağ kenarındaki tutamak: sürerken genişlik DOM'a, bırakınca
 * `save`e yazılıyor. Sürüklemeden basıp bırakmak hiçbir şey yazmıyor. `along`
 * aynı sütunda duran öğe: genişliği birlikte değişiyor.
 */
export function dragWidth(
  event: React.MouseEvent<HTMLElement>,
  { min, max }: { min: number; max: number },
  save: (width: number) => void,
  along?: HTMLElement | null,
) {
  const panel = event.currentTarget.parentElement;
  if (event.button !== 0 || !panel) return;
  event.preventDefault();
  const startX = event.clientX;
  const startWidth =
    Math.round(panel.getBoundingClientRect().width) || parseInt(panel.style.width, 10);
  let width: number | null = null;
  const move = (e: MouseEvent) => {
    width = Math.min(max, Math.max(min, Math.round(startWidth + e.clientX - startX)));
    panel.style.width = `${width}px`;
    if (along) along.style.width = panel.style.width;
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    if (width !== null) save(width);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}
