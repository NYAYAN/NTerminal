// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Favorite, Group } from "../types";

/**
 * Favori kopyalama.
 *
 * BİLDİRİLEN: "favoriler sekmesinde birden fazla kez kopyalama yapınca her zaman
 * ilk kopyalamayı veriyor." Favoriye tıklayıp kısayola basınca panoya favori
 * değil, terminalde daha önce seçilmiş metin gidiyordu. Tuşu `App` yakalıyor, o
 * yüzden uygulamanın tamamı çiziliyor.
 */

const h = vi.hoisted(() => ({ favorites: [] as unknown[], write: vi.fn() }));

vi.mock("../lib/ipc", async (original) => {
  const actual = await original<Record<string, unknown>>();
  const listeners = Object.keys(actual).filter((name) => /^on[A-Z]/.test(name));
  return {
    ...actual,
    ...Object.fromEntries(listeners.map((name) => [name, async () => () => {}])),
    api: new Proxy(
      {
        clipboardWriteText: (text: string) => h.write(text),
        favoritesList: async () => h.favorites,
      } as Record<string, unknown>,
      { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
    ),
  };
});
vi.mock("@tauri-apps/api/window", () => {
  const listen = async () => () => {};
  const window_ = new Proxy(
    {},
    { get: (_, prop) => (String(prop).startsWith("on") ? listen : async () => false) },
  );
  return { getCurrentWindow: () => window_ };
});
vi.mock("./TerminalArea", () => ({ TerminalArea: () => <div data-testid="terminal" /> }));

const { setLanguage } = await import("../lib/i18n");
const { setPlatform } = await import("../lib/platform");
const { sessions, useStore } = await import("../store/useStore");
let App: typeof import("../App").App;
beforeAll(async () => {
  ({ App } = await import("../App"));
}, 60_000);

const COMMANDS = ["npm run dev", "docker compose up", "git fetch --all"];
const start = useStore.getState();
const toast = () => useStore.getState().ui.toast;
const row = (command: string) =>
  [...document.querySelectorAll<HTMLElement>(".fav-item")].find((e) => e.textContent!.includes(command))!;
/** Terminalde seçili duran metnin kopyalanması. */
const copyTerminal = vi.fn(async () => true);
let terminalSelected = true;

async function app(platform: "windows" | "macos") {
  setPlatform(platform);
  const { settings } = useStore.getState();
  const keybindings = { ...settings.keybindings, copy: platform === "macos" ? "Cmd+C" : "Ctrl+Shift+C" };
  useStore.setState({ settings: { ...settings, keybindings } });
  render(<App />);
  await act(async () => {});
}

/** Gerçek tıklama gibi: önce `mousedown`, sonra `click`. */
const click = (element: Element, count = 1) =>
  act(async () => {
    for (let i = 0; i < count; i++) {
      fireEvent.mouseDown(element);
      fireEvent.click(element);
    }
    if (count > 1) fireEvent.doubleClick(element);
  });

const pressCopy = () =>
  act(async () => {
    const mac = useStore.getState().settings.keybindings.copy === "Cmd+C";
    const mods = mac ? { metaKey: true } : { ctrlKey: true, shiftKey: true };
    // Değiştirici önce basılıyor; seçimi bırakmamalı.
    fireEvent.keyDown(document.activeElement!, { key: mac ? "Meta" : "Control", ...mods });
    fireEvent.keyDown(document.activeElement!, { key: mac ? "c" : "C", code: "KeyC", ...mods });
  });

beforeEach(() => {
  setLanguage("tr");
  h.write.mockReset().mockResolvedValue(undefined);
  copyTerminal.mockClear();
  h.favorites = COMMANDS.map(
    (command, i): Favorite => ({
      id: `f${i}`, command, label: null, note: null, groupId: null, folder: null,
      cwd: null, alias: null, createdAt: i, usedCount: 0, lastUsedAt: null,
    }),
  );
  const tab = {
    id: "t1", title: "t1", customTitle: null, profileId: "p1", cwd: null, createdAt: 0,
    lastActiveAt: 0, hasScrollback: false, lastCommand: null, locked: false,
  };
  const group: Group = {
    id: "g1", name: "g1", color: null, icon: null, collapsed: false, favorite: false, ungrouped: false,
    defaultProfileId: null, defaultCwd: null, env: {}, activeTabId: "t1", tabs: [tab],
  };
  terminalSelected = true;
  const session = { cwd: null, runUrls: () => [], hasSelection: () => terminalSelected, copySelection: copyTerminal };
  const rest = () => undefined;
  sessions.set("t1", new Proxy(session, { get: (o, p) => (p in o ? Reflect.get(o, p) : rest) }) as never);
  useStore.setState({
    ...start,
    ready: true,
    bootError: null,
    groups: [group],
    activeGroupId: "g1",
    favorites: h.favorites as Favorite[],
    ui: { ...start.ui, historyOpen: true, panelMode: "favorites" },
  });
});

afterEach(() => {
  cleanup();
  sessions.clear();
});

describe.each(["windows", "macos"] as const)("%s: tıklanan favori ve kopyalama kısayolu", (platform) => {
  it("art arda her birini kopyalıyor, terminalde seçili metni değil", async () => {
    await app(platform);
    for (const command of COMMANDS) {
      await click(row(command));
      await pressCopy();
      expect(toast()).toMatchObject({ text: `Kopyalandı: ${command}`, tone: "ok" });
    }
    expect(h.write.mock.calls.flat()).toEqual(COMMANDS);
    expect(copyTerminal).not.toHaveBeenCalled();
  });

  it.each([
    ["başka bir yere tıklayınca", () => click(screen.getByTestId("terminal"))],
    ["bir tuşa basınca", () => act(async () => void fireEvent.keyDown(document.body, { key: "x" }))],
    ["çift tıklayıp çalıştırınca", () => click(row(COMMANDS[1]), 2)],
    ["▶ ile çalıştırınca", () => click(row(COMMANDS[1]).querySelector("button")!)],
  ])("%s kopyalama yine terminalin", async (_, leave) => {
    await app(platform);
    await click(row(COMMANDS[0]));
    await leave();
    expect(document.querySelector(".fav-item.sel")).toBeNull();
    await pressCopy();
    expect(h.write).not.toHaveBeenCalled();
    expect(copyTerminal).toHaveBeenCalledOnce();
  });
});

it("mac'te komut çalışırken seçili favoriyi kopyalamak durdurmayı silahlandırmıyor", async () => {
  terminalSelected = false;
  await app("macos");
  await act(async () => useStore.setState({ running: { t1: true } }));
  await click(row(COMMANDS[2]));
  await pressCopy();
  expect(h.write.mock.calls.flat()).toEqual([COMMANDS[2]]);
  expect(useStore.getState().stopArmed).toBeNull();
});

describe("sağ tık menüsü", () => {
  const copyFromMenu = async (command: string) => {
    await act(async () => void fireEvent.contextMenu(row(command)));
    const item = [...document.querySelectorAll(".ctx-item")].find((e) => e.textContent!.startsWith("Komutu kopyala"))!;
    expect(item.textContent).toContain("Ctrl+Shift+C");
    await click(item);
  };

  it("her seferinde sağ tıklananı kopyalıyor ve bunu söylüyor", async () => {
    await app("windows");
    for (const command of COMMANDS) {
      await copyFromMenu(command);
      expect(toast()?.text).toBe(`Kopyalandı: ${command}`);
    }
    expect(h.write.mock.calls.flat()).toEqual(COMMANDS);
  });

  it("panoya yazılamazsa sessiz kalmıyor", async () => {
    h.write.mockRejectedValue("pano başka bir programda açık");
    await app("windows");
    await copyFromMenu(COMMANDS[0]);
    expect(toast()).toMatchObject({ text: "Panoya kopyalanamadı", tone: "err" });
  });
});
