// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect } from "vitest";

import { setLanguage } from "../lib/i18n";
import { setPlatform } from "../lib/platform";
import { useMcp } from "../store/useMcp";
import { useStore } from "../store/useStore";
import { zincirKorumasi } from "../test/timeoutChain";
import type { Design } from "../lib/design";
import { SettingsDialog } from "./SettingsDialog";

/**
 * Sıkı tasarımda Ayarlar: pencere değil tam sayfa, on üç yerine on bir bölüm,
 * arama sonuçları sayfanın içinde. Öteki tasarımların penceresi
 * `SettingsDialog.test.tsx`te; buradaki son grup onun değişmediğini bağlıyor.
 *
 * Süre sınırının ve sarılı `it`in gerekçesi orada: "Zaman aşımı zinciri".
 */

const { it, adim, birakilaniBekle } = zincirKorumasi(20_000);

const settle = () => adim(() => new Promise((r) => setTimeout(r, 10)));

const initial = useStore.getState();

function setDesign(design: Design) {
  const { settings } = useStore.getState();
  useStore.setState({
    settings: { ...settings, appearance: { ...settings.appearance, design } },
  });
}

beforeEach(() => {
  setLanguage("tr");
  setPlatform("windows");
  useStore.setState({
    settings: initial.settings,
    ui: { ...initial.ui, settingsOpen: true },
  });
  setDesign("compact");
  useMcp.setState({
    status: {
      config: { enabled: false, port: 47821, read: true, write: false, run: "off" },
      running: false,
      url: "",
      error: null,
    },
  });
});

afterEach(async () => {
  await birakilaniBekle();
  cleanup();
  useStore.setState({ settings: initial.settings, ui: initial.ui });
});

const ui = () => useStore.getState().ui;
const sections = (c: HTMLElement) =>
  [...c.querySelectorAll<HTMLElement>(".settings-nav button")].map((b) => b.textContent);
const current = (c: HTMLElement) => c.querySelector(".settings-nav button.on")?.textContent;
const headings = (c: HTMLElement) =>
  [...c.querySelectorAll(".modal-body h3")].map((h) => h.textContent);
const searchBox = (c: HTMLElement) =>
  c.querySelector<HTMLInputElement>(".settings-search input")!;
const button = (root: ParentNode, name: string) =>
  [...root.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent === name || b.getAttribute("aria-label") === name,
  )!;
const setting = (c: HTMLElement, key: string) =>
  c.querySelector<HTMLElement>(`[data-setting="${key}"]`)!;

async function open(section?: string) {
  const view = render(<SettingsDialog />);
  await settle();
  if (section) {
    fireEvent.click(button(view.container.querySelector(".settings-nav")!, section));
    await settle();
  }
  return view.container;
}

async function search(c: HTMLElement, text: string) {
  fireEvent.change(searchBox(c), { target: { value: text } });
  await settle();
}

describe("Ayarlar sayfası", () => {
  it("pencere değil sayfa: örtü yok, başlıkta geri düğmesi, arama ve sıfırlama", async () => {
    const c = await open();
    expect(c.querySelector(".overlay, .modal")).toBe(null);
    const page = c.querySelector(".page.set-page")!;
    expect(page.getAttribute("role")).toBe("dialog");
    // Başlık çubuğu örtülmüyor; sayfa kendini "her şeyi kapattım" diye tanıtmıyor.
    expect(page.hasAttribute("aria-modal")).toBe(false);
    const bar = page.querySelector(".page-bar")!;
    expect(bar.contains(searchBox(c))).toBe(true);
    expect(button(bar, "Ayarları sıfırla")).toBeDefined();
    expect(document.activeElement).toBe(searchBox(c));

    fireEvent.click(bar.querySelector("button")!);
    expect(ui().settingsOpen).toBe(false);
  });

  it("on bir bölüm; Oturum ve Geçmiş'in ayarları Genel'in içinde", async () => {
    const c = await open();
    expect(sections(c)).toEqual([
      "Genel",
      "Görünüm",
      "Terminal",
      "Profiller",
      "Gruplar",
      "Kısayollar",
      "İşler",
      "MCP",
      "Yedekleme",
      "Güvenlik",
      "Hakkında",
    ]);
    expect(current(c)).toBe("Genel");
    for (const key of [
      "settings.languageLabel",
      "settings.restoreSessionLabel",
      "settings.confirmCloseTab",
      "settings.historyLimit",
      "settings.historyDedupeDefault",
    ]) {
      expect(setting(c, key), key).not.toBe(null);
    }
    // Bir başlık iki kez yazılmasın: üç bölüm tek sayfada birleşti.
    expect(new Set(headings(c)).size).toBe(headings(c).length);
  });

  it("öteki tasarımda var olan bölüm istenince birleştiği sayfa açılıyor", async () => {
    for (const settingsSection of ["history", "session"] as const) {
      useStore.getState().setUi({ settingsSection });
      const c = await open();
      expect(current(c)).toBe("Genel");
      cleanup();
    }
  });

  it("sonuçlar sayfanın içinde, bölümler yerinde; tıklanınca satırına gidiyor", async () => {
    const c = await open();
    await search(c, "imleç");
    expect(sections(c)).toHaveLength(11);
    const hits = [...c.querySelectorAll<HTMLElement>(".modal-body .settings-result")];
    expect(hits.length).toBeGreaterThan(0);
    // Aranan metin adın içinde işaretli; sonuçların altında bölüm çizilmiyor.
    expect(hits[0].querySelector("mark")!.textContent!.toLocaleLowerCase("tr")).toBe("imleç");
    expect(headings(c)).toEqual([]);

    fireEvent.click(hits[0]);
    await settle();
    expect(c.querySelector(".settings-results")).toBe(null);
    expect(c.querySelector(".found [data-setting], .found[data-setting]")).not.toBe(null);
    // Arama metni duruyor: kutuya basınca sonuçlar geri geliyor.
    expect(searchBox(c).value).toBe("imleç");
    fireEvent.click(searchBox(c));
    await settle();
    expect(c.querySelector(".settings-results")).not.toBe(null);
  });

  it("Geçmiş'in ayarı aramada Genel'de görünüyor ve oraya götürüyor", async () => {
    const c = await open("Hakkında");
    await search(c, "azami kayıt");
    const hit = c.querySelector<HTMLElement>(".settings-result")!;
    expect(hit.querySelector(".settings-result-section")!.textContent).toBe("Genel");
    fireEvent.click(hit);
    await settle();
    expect(current(c)).toBe("Genel");
  });

  it("sayı ayarı iki düğmeyle değişiyor, değer aralarında", async () => {
    const c = await open("Görünüm");
    const size = () => useStore.getState().settings.appearance.fontSize;
    const row = [...c.querySelectorAll<HTMLElement>(".range-stepper")].find(
      (el) => el.querySelector("output")?.textContent === `${size()} px`,
    )!;
    expect(row.querySelector("input")).toBe(null);
    const before = size();
    await act(async () => void fireEvent.click(button(row, "Artır")));
    expect(size()).toBe(before + 1);
    expect(row.querySelector("output")!.textContent).toBe(`${before + 1} px`);
    await act(async () => void fireEvent.click(button(row, "Azalt")));
    expect(size()).toBe(before);
  });

  it("tasarım buradan değişiyor: sayfa pencereye, pencere sayfaya dönüyor", async () => {
    const c = await open("Görünüm");
    const picker = () => c.querySelector<HTMLSelectElement>('select[aria-label="Arayüz tasarımı"]')!;
    expect([...picker().options].map((o) => o.text)).toEqual([
      "Premium",
      "Kokpit",
      "Klasik",
      "Sıkı",
    ]);
    expect(picker().value).toBe("compact");

    fireEvent.change(picker(), { target: { value: "kokpit" } });
    await settle();
    expect(useStore.getState().settings.appearance.design).toBe("kokpit");
    expect(c.querySelector(".modal.settings")).not.toBe(null);
    expect(c.querySelector(".page")).toBe(null);
    // Aynı bölümde ve odak pencerede; kullanıcı kaldığı yerden sürdürüyor.
    expect(current(c)).toBe("Görünüm");
    expect(c.querySelector(".modal")!.contains(document.activeElement)).toBe(true);

    fireEvent.click(c.querySelector('.design-card[data-design="compact"]')!);
    await settle();
    expect(c.querySelector(".page.set-page")).not.toBe(null);
    expect(current(c)).toBe("Görünüm");
  });
});

describe("Ayarlar'ın üstüne açılanlar", () => {
  const states = [
    { page: "ports" },
    { page: "jobs" },
    { treeOpen: true },
    { historyOpen: true, panelMode: "git" },
    { column: "sessions" },
  ] as const;

  it("Sıkı'da sayfa ya da panel açmak Ayarlar'ı kapatıyor", () => {
    for (const patch of states) {
      useStore.setState({ ui: { ...initial.ui, settingsOpen: true } });
      act(() => useStore.getState().setUi(patch));
      expect(ui().settingsOpen, JSON.stringify(patch)).toBe(false);
    }
  });

  it("arkada açık duran sayfanın düğmesi onu öne getiriyor, kapatmıyor", () => {
    useStore.setState({ ui: { ...initial.ui, page: "ports", settingsOpen: true } });
    act(() => useStore.getState().togglePage("ports"));
    expect([ui().page, ui().settingsOpen]).toEqual(["ports", false]);

    useStore.setState({
      ui: { ...initial.ui, page: "session", column: "sessions", settingsOpen: true },
    });
    act(() => useStore.getState().toggleColumn("sessions"));
    expect([ui().column, ui().settingsOpen]).toEqual(["sessions", false]);
  });

  it("öteki tasarımlarda pencere üstte kalıyor", () => {
    for (const design of ["premium", "kokpit", "classic"] as const) {
      setDesign(design);
      for (const patch of states) {
        useStore.setState({ ui: { ...initial.ui, settingsOpen: true } });
        act(() => useStore.getState().setUi(patch));
        expect(ui().settingsOpen, `${design} ${JSON.stringify(patch)}`).toBe(true);
      }
    }
  });
});

describe("öteki tasarımlarda pencere aynı", () => {
  it("on üç bölüm, kartlı seçici, kaydırıcı; Sıkı'nın hiçbir öğesi yok", async () => {
    for (const design of ["premium", "kokpit", "classic"] as const) {
      setDesign(design);
      const c = await open("Görünüm");
      expect(sections(c)).toHaveLength(13);
      expect(c.querySelectorAll(".design-card")).toHaveLength(4);
      expect(c.querySelector(".range-stepper input[type=range]")).not.toBe(null);
      expect(c.querySelector(".set-row, .set-ctl, .set-saved, .preview-card, output")).toBe(null);
      cleanup();
    }
  });
});
