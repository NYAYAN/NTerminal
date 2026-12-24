import { fireEvent } from "@testing-library/react";

/**
 * jsdom `getBoundingClientRect` her zaman sıfır döndürüyor; "imlecin öğenin
 * hangi yarısında olduğu" kararı ölçüye dayandığı için ölçüyü kendimiz
 * veriyoruz. Aksi halde her bırakma "önüne" sayılır ve testler yalnızca yarım
 * davranışı görür.
 */
export function withRect(el: Element, rect: { left?: number; top?: number; width: number; height: number }) {
  const full = { left: rect.left ?? 0, top: rect.top ?? 0, width: rect.width, height: rect.height };
  el.getBoundingClientRect = () =>
    ({
      ...full,
      right: full.left + full.width,
      bottom: full.top + full.height,
      x: full.left,
      y: full.top,
      toJSON: () => full,
    }) as DOMRect;
}

/** HTML5 sürükleme olayları `dataTransfer` bekliyor; jsdom'da yok. */
export function dataTransfer() {
  const store = new Map<string, string>();
  return {
    effectAllowed: "none",
    dropEffect: "none",
    setData: (format: string, value: string) => void store.set(format, value),
    getData: (format: string) => store.get(format) ?? "",
    setDragImage: () => {},
    types: [] as string[],
    items: [] as unknown[],
    files: [] as unknown[],
    clearData: () => void store.clear(),
  };
}

/**
 * `dragover` olayını koordinatlarıyla gönderir.
 *
 * jsdom `DragEvent`i uygulamıyor; Testing Library bu yüzden generic `Event`e
 * düşüyor ve `clientX`/`clientY` kayboluyor (0 geliyor). "İmleç öğenin hangi
 * yarısında" kararı tam olarak bu iki değere dayandığı için olayı `MouseEvent`
 * olarak kendimiz kuruyoruz.
 *
 * Bu yamayı yazana kadar "önüne bırak" testleri geçiyordu ama YANLIŞ SEBEPLE:
 * koordinat 0 geldiği için karar her zaman "önüne" çıkıyordu.
 *
 * Oraya bırakılabiliyorsa `true`.
 */
export function dragOverAt(
  el: Element,
  dt: ReturnType<typeof dataTransfer>,
  clientX: number,
  clientY: number,
) {
  const event = new MouseEvent("dragover", {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
  });
  Object.defineProperty(event, "dataTransfer", { value: dt });
  // Bırakma ancak `preventDefault` çağrılınca kabul ediliyor.
  return !fireEvent(el, event);
}
