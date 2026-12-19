// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { BlockView } from "../lib/blocks";
import { setLanguage } from "../lib/i18n";
import { sessions, useStore } from "../store/useStore";
import type { TerminalSession } from "../terminal/TerminalSession";
import { TerminalBlocks } from "./TerminalBlocks";

/**
 * Blok rozetleri (dizin, süre, çıkış kodu) çıktı metnini ASLA örtmemeli.
 *
 * BİLDİRİLEN: PowerShell'de `ng serve`in kırmızı hata satırlarının üstünde
 * dizin rozeti ve "72 ms" duruyordu. Rozetler bloğun işaretçi satırına
 * çiziliyor ve başlık kipinde o satırın boş olduğu varsayılıyordu; işaretçi
 * hata metnine denk gelince ikisi de metnin üstüne biniyordu.
 *
 * ÖLÇÜLEN: görünümün üstünden taşan bloğun süre rozeti, kırpılmış
 * dikdörtgenin tepesine — görünen ilk çıktı satırına — iniyordu.
 */
const TAB = "t1";

function makeBlock(over: Partial<BlockView> = {}): BlockView {
  return {
    id: "b1",
    startLine: 2,
    endLine: 8,
    command: "ng serve",
    cwd: "C:\\Github\\Portal",
    exitCode: 1,
    durationMs: 72,
    running: false,
    ...over,
  };
}

/** Katmanın oturumdan çağırdığı yüzey; gerçek oturum jsdom'da kurulamıyor. */
function fakeSession(
  lines: Record<number, string>,
  { headers = true, viewportTop = 0, block = makeBlock() } = {},
) {
  return {
    blockGeometry: () => ({ top: 0, left: 0, width: 600, rows: 10, cellHeight: 17, viewportTop }),
    altScreenActive: () => false,
    hasBlockHeaders: () => headers,
    restoreDividerLine: () => null,
    setBlockListener: () => {},
    blockHasContent: () => true,
    isLineBlank: (y: number) => (lines[y] ?? "").trim() === "",
    snapshotBlocks: () => [block],
  } as unknown as TerminalSession;
}

function renderLayer(session: TerminalSession) {
  sessions.set(TAB, session);
  const { container } = render(<TerminalBlocks tabId={TAB} />);
  // Kontrol: bloğun kendisi çizildi. Yoksa aşağıdaki "rozet yok" beklentileri
  // katman boş kaldığında da geçer ve koşulun kendisini hiç sınamaz.
  expect(container.querySelector(".block"), "blok çizilmedi").not.toBeNull();
  return {
    cwd: container.querySelector(".block-cwd"),
    badge: container.querySelector(".block-badge"),
  };
}

beforeEach(() => {
  setLanguage("tr");
  const state = useStore.getState();
  useStore.setState({
    settings: {
      ...state.settings,
      behavior: { ...state.settings.behavior, commandBlocks: true },
    },
  });
});

afterEach(() => {
  cleanup();
  sessions.delete(TAB);
});

describe("TerminalBlocks rozetleri", () => {
  it("başlık satırı boşsa dizin ve süre rozeti çiziliyor", () => {
    const { cwd, badge } = renderLayer(fakeSession({ 3: "ng serve" }));
    expect(cwd).not.toBeNull();
    expect(badge?.querySelector(".block-dur")?.textContent).toBe("72 ms");
    expect(badge?.querySelector(".block-code")?.textContent).toBe("1");
  });

  it("başlık satırında metin varsa ne dizin ne süre rozeti çiziliyor (metni örtmesin)", () => {
    const { cwd, badge } = renderLayer(
      fakeSession({ 2: "+ CategoryInfo          : ObjectNotFound: (ng:String) [], CommandNotFoundException" }),
    );
    expect(cwd, "dizin rozeti hata metninin üstüne çizildi").toBeNull();
    expect(badge, "süre rozeti hata metninin üstüne çizildi").toBeNull();
  });

  it("başlık bildirmeyen kabukta (bash, zsh, cmd) süre rozeti istem satırında kalıyor", () => {
    // Bu kabuklar ilk satıra istemi yazıyor: satırın dolu olması beklenen
    // durum, rozetin yeri yine orası. Boş satır şartı burada rozeti silerdi.
    const { cwd, badge } = renderLayer(
      fakeSession({ 2: "user@host:~/portal$ ng serve" }, { headers: false }),
    );
    expect(cwd).toBeNull();
    expect(badge, "istem satırındaki süre rozeti kayboldu").not.toBeNull();
  });

  it.each([true, false])(
    "blok görünümün üstünden taşınca rozetler görünen ilk satıra inmiyor (başlık kipi: %s)",
    (headers) => {
      // Görünüm 5. satırdan başlıyor, blok 2. satırda: dikdörtgen görünümün
      // başına kırpılıyor. Satırlar bilerek boş — sınanan şey yalnızca kırpma.
      const { cwd, badge } = renderLayer(
        fakeSession({}, { headers, viewportTop: 5, block: makeBlock({ endLine: 20 }) }),
      );
      expect(cwd).toBeNull();
      expect(badge, "süre rozeti görünen ilk çıktı satırına çizildi").toBeNull();
    },
  );
});
