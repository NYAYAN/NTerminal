// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setLanguage } from "../lib/i18n";
import { useStore } from "../store/useStore";
import type { Appearance, Group, TabState } from "../types";
import { GroupRail } from "./GroupRail";
import { GroupSidebar } from "./GroupSidebar";
import { StatusBar } from "./StatusBar";
import { TabBar } from "./TabBar";

/**
 * Bildirimleri aç/kapat: sekmede ve grupta sağ tık, hepsi için zil.
 *
 * İSTEK: "bu bildirimleri açıp kapatabileceğimiz yapı olmalı" ve "claude kelimesi
 * olmasın ama bildirim/aç kapa yazsa yeterli". Kapalıyken bildirimin gerçekten
 * çıkmadığını `turnNotices.test.ts` bağlıyor.
 */

function tab(id: string): TabState {
  return {
    id,
    title: id,
    customTitle: null,
    profileId: "p1",
    cwd: null,
    createdAt: 0,
    lastActiveAt: 0,
    hasScrollback: false,
    lastCommand: null,
    locked: false,
  };
}

function group(id: string, tabs: TabState[]): Group {
  return {
    id,
    name: id,
    color: null,
    icon: null,
    collapsed: false,
    favorite: false,
    ungrouped: false,
    defaultProfileId: null,
    defaultCwd: null,
    env: {},
    activeTabId: tabs[0].id,
    tabs,
  };
}

const initial = useStore.getState();
const state = () => useStore.getState();

const KOKPIT: Partial<Appearance> = { design: "kokpit", railExpanded: false };
const AGAC: Partial<Appearance> = { design: "kokpit", railExpanded: true, railTabs: true };
const PREMIUM: Partial<Appearance> = { design: "premium" };

function seed(appearance: Partial<Appearance>) {
  const { settings } = initial;
  useStore.setState({
    groups: [group("g1", [tab("a"), tab("b")]), group("g2", [tab("c")])],
    activeGroupId: "g1",
    settings: { ...settings, appearance: { ...settings.appearance, ...appearance } },
  });
}

const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(".ctx-menu button.ctx-item")].find(
    (el) => el.querySelector(".ctx-label")?.textContent === label,
  );
function pick(row: Element, label: string) {
  fireEvent.contextMenu(row);
  fireEvent.click(menuItem(label)!);
}
/** Satır o sözle duruyor ama basılamıyor. */
function dimmed(row: Element, label: string) {
  fireEvent.contextMenu(row);
  const dim = menuItem(label)?.disabled;
  fireEvent.keyDown(window, { key: "Escape" });
  return dim;
}

beforeEach(() => {
  setLanguage("tr");
});

afterEach(() => {
  cleanup();
  useStore.setState({ groups: [], activeGroupId: null, settings: initial.settings, ui: initial.ui });
});

describe("sekmede", () => {
  it.each([
    ["kart", KOKPIT, <GroupSidebar />, ".tab-row"],
    ["ağaç satırı", AGAC, <GroupRail />, ".grail-tab"],
    ["sekme şeridi", PREMIUM, <TabBar />, ".tab"],
  ])("%s: menüden kapanıp açılıyor, işareti yalnız onda", (_, appearance, view, selector) => {
    seed(appearance);
    const { container } = render(view);
    const rows = () => [...container.querySelectorAll(selector)].slice(0, 2);
    const muted = () => state().groups[0].tabs.map((item) => !!item.muted);
    const marks = () => rows().map((row) => !!row.querySelector(".muted-mark"));

    pick(rows()[1], "Bildirimleri kapat");
    expect(muted()).toEqual([false, true]);
    expect(marks()).toEqual([false, true]);

    pick(rows()[1], "Bildirimleri aç");
    expect(muted()).toEqual([false, false]);
    expect(marks()).toEqual([false, false]);
  });
});

describe("grupta", () => {
  it.each([
    ["dar raydaki karo", KOKPIT, <GroupRail />, ".grail-item"],
    ["geniş raydaki karo", AGAC, <GroupRail />, ".grail-item"],
    ["kenar çubuğundaki başlık", PREMIUM, <GroupSidebar />, ".group-row"],
  ])("%s: menüden kapanıp açılıyor", (_, appearance, view, selector) => {
    seed(appearance);
    const { container } = render(view);
    const heads = () => [...container.querySelectorAll(selector)];
    const marks = () => heads().map((head) => !!head.querySelector(".muted-mark"));

    pick(heads()[1], "Bildirimleri kapat");
    expect(state().groups.map((item) => !!item.muted)).toEqual([false, true]);
    expect(marks()).toEqual([false, true]);

    pick(heads()[1], "Bildirimleri aç");
    expect(marks()).toEqual([false, false]);
  });

  it("sekmesinin satırı sönük: orada açmak bildirimi geri getirmezdi", () => {
    seed(PREMIUM);
    const { container } = render(<GroupSidebar />);
    pick(container.querySelector(".group-row")!, "Bildirimleri kapat");
    const [first, , other] = container.querySelectorAll(".tab-row");
    expect(dimmed(first, "Bildirimleri aç (grupta kapalı)")).toBe(true);
    expect(dimmed(other, "Bildirimleri kapat")).toBe(false);
  });
});

// İSTEK: "şu anki yerinde fazla yer kaplıyor", "favorilerin sağı mantıklı".
describe("zil", () => {
  it.each([
    ["ray", KOKPIT, <GroupRail />, ".grail-item"],
    ["kenar çubuğu", PREMIUM, <GroupSidebar />, ".group-row, .tab-row"],
  ])("%s: hepsini kapatıp açıyor; tek tek kapatılanlar kapalı kalıyor", (_, appearance, view, selector) => {
    seed(appearance);
    state().updateTab("b", { muted: true });
    const { container, getByLabelText } = render(
      <>
        {view}
        <StatusBar />
      </>,
    );
    const rows = () => [...container.querySelectorAll(selector)];

    fireEvent.click(getByLabelText("Bildirimleri kapat"));
    expect(state().settings.behavior.notifyClaudeDone).toBe(false);
    expect(rows().map((row) => dimmed(row, "Bildirimleri aç (hepsi kapalı)"))).toEqual(rows().map(() => true));

    fireEvent.click(getByLabelText("Bildirimleri aç"));
    expect(state().settings.behavior.notifyClaudeDone).toBe(true);
    expect(state().groups[0].tabs.map((item) => !!item.muted)).toEqual([false, true]);
  });

  it("durum çubuğunda Favoriler'in sağında; hâlini simgesi, işini ipucu söylüyor", () => {
    seed(KOKPIT);
    const { container } = render(<StatusBar />);
    const buttons = () => [...container.querySelectorAll<HTMLElement>(".statusbar button")];
    const bell = () => buttons().at(-1)!;
    const on = bell().innerHTML;
    expect(buttons().at(-2)!.textContent).toBe("★ Favoriler");
    expect(bell().title).toBe("Bildirimleri kapat");
    fireEvent.click(bell());
    expect(bell().title).toBe("Bildirimleri aç");
    expect(bell().innerHTML).not.toBe(on);
  });
});
