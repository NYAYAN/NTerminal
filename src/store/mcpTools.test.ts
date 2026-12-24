// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * MCP araçlarının arayüz yarısı: geri alınamaz iş onaysız olmuyor, ayar aracı
 * kendi frenini kaldıramıyor, ortam değerleri dışarı çıkmıyor.
 */

const h = vi.hoisted(() => ({
  calls: [] as [string, unknown[]][],
  answers: {} as Record<string, (...args: never[]) => unknown>,
}));

vi.mock("../lib/ipc", () => ({
  api: new Proxy(
    {},
    {
      get: (_, name: string) => async (...args: never[]) => {
        h.calls.push([name, args]);
        return h.answers[name]?.(...args);
      },
    },
  ),
  onMcpCall: async () => () => {},
  onPtyExit: async () => () => {},
}));

const { setLanguage } = await import("../lib/i18n");
const { resolveConfirm, sessions, useStore } = await import("./useStore");
const { CONFIRM_MS, TOOLS, answerMcpCall } = await import("./mcpTools");

const initial = useStore.getState();
const store = () => useStore.getState();
const called = (name: string) => h.calls.filter(([n]) => n === name).map(([, args]) => args);
const tick = () => vi.advanceTimersByTimeAsync(0);

/** Aracı çağırır; yanıt Rust'a giden biçimiyle. */
async function call(tool: string, args: Record<string, unknown> = {}, run: "off" | "ask" | "on" = "on") {
  await answerMcpCall({ id: 1, tool, args, run });
  const [, ok, text] = called("mcpReply").at(-1) as [number, boolean, string];
  return { ok, text };
}

function tab(id: string, patch = {}) {
  return {
    id, title: id, customTitle: null, profileId: "p", cwd: `C:/work/${id}`, createdAt: 0,
    lastActiveAt: 0, hasScrollback: false, lastCommand: null, locked: false, ...patch,
  };
}

function group(id: string, tabs: ReturnType<typeof tab>[], patch = {}) {
  return {
    id, name: id, color: null, icon: null, collapsed: false, ungrouped: false, favorite: false,
    defaultProfileId: null, defaultCwd: null, env: {}, activeTabId: tabs[0]?.id ?? null, tabs, ...patch,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  setLanguage("tr");
  h.calls = [];
  h.answers = { mcpResolvePath: ((_: string[], path: string) => path) as never };
  const { settings } = initial;
  useStore.setState({
    ...initial,
    groups: [group("g1", [tab("t1"), tab("t2", { locked: true })]), group("g2", [tab("t3")])],
    activeGroupId: "g1",
    settings: { ...settings, behavior: { ...settings.behavior, confirmCloseTab: "never" } },
  });
});

afterEach(() => {
  sessions.clear();
  vi.useRealTimers();
});

describe("sözleşme", () => {
  it("Rust'taki her aracın bir karşılığı var, fazlası yok", () => {
    const listed = JSON.parse(
      readFileSync(join(process.cwd(), "src-tauri/src/mcp_tools.json"), "utf8"),
    ) as { name: string }[];
    expect(Object.keys(TOOLS).sort()).toEqual(listed.map((tool) => tool.name).sort());
  });

  it("nesne prototipindeki adlar araç sayılmıyor", async () => {
    expect((await call("constructor")).ok).toBe(false);
  });
});

describe("onay", () => {
  it("kapatma onayı 'hiçbir zaman' olsa da sekme sorulmadan kapanmıyor", async () => {
    const done = call("close_tab", { tab_id: "t1" });
    await tick();
    const request = store().ui.confirm!;
    expect(request.guarded).toBe(true);
    expect(request.detail).toContain("MCP");
    expect(called("mcpAttention")).toHaveLength(1);
    expect(store().groups[0].tabs).toHaveLength(2);
    resolveConfirm(request.id, true);
    expect((await done).ok).toBe(true);
    expect(store().groups[0].tabs.map((x) => x.id)).toEqual(["t2"]);
  });

  it("yanıt gelmezse reddediliyor ve pencere kapanıyor", async () => {
    const done = call("close_tab", { tab_id: "t1" });
    await vi.advanceTimersByTimeAsync(CONFIRM_MS + 1);
    const { ok, text } = await done;
    expect(ok).toBe(false);
    expect(text).toContain("declined");
    expect(store().ui.confirm).toBeNull();
    expect(store().groups[0].tabs).toHaveLength(2);
  });

  it("kullanıcının açık sorusunu kapatmıyor", async () => {
    const own = store().askConfirm({ title: "x", message: "y" });
    const id = store().ui.confirm!.id;
    expect((await call("delete_group", { group_id: "g2" })).ok).toBe(false);
    expect(store().ui.confirm?.id).toBe(id);
    resolveConfirm(id, true);
    expect(await own).toBe(true);
  });

  it.each([
    ["delete_group", { group_id: "g2" }],
    ["delete_favorite", { id: "f1" }],
    ["delete_history", { ids: ["h1"] }],
    ["git_push", { tab_id: "t1" }],
    ["git_revert", { tab_id: "t1", file: "a.txt" }],
    ["git_stash_drop", { tab_id: "t1", id: "s1" }],
  ])("%s reddedilince hiçbir şey yapmıyor", async (tool, args) => {
    useStore.setState({ favorites: [{ id: "f1", command: "ls", label: null }] as never });
    h.answers.gitInfo = () => ({ branch: "main", root: "C:/work", changes: [{ status: " M", path: "a.txt" }] });
    h.answers.gitStashes = () => [{ id: "s1", name: "" }];
    const done = call(tool, args);
    await vi.advanceTimersByTimeAsync(10);
    resolveConfirm(store().ui.confirm!.id, false);
    expect((await done).ok).toBe(false);
    for (const name of ["favoritesRemove", "historyDelete", "gitPush", "gitRevert", "gitStashDrop"]) {
      expect(called(name), name).toEqual([]);
    }
    expect(store().groups).toHaveLength(2);
  });

  it("kilitli sekme sorulmadan reddediliyor", async () => {
    expect((await call("close_tab", { tab_id: "t2" })).text).toContain("locked");
    expect((await call("delete_group", { group_id: "g1" })).text).toContain("locked");
    expect(store().ui.confirm).toBeNull();
  });

  it("push beklerken dal değiştiyse gitmiyor", async () => {
    let branch = "main";
    h.answers.gitInfo = () => ({ branch, root: "C:/work", changes: [] });
    const done = call("git_push", { tab_id: "t1" });
    await vi.advanceTimersByTimeAsync(10);
    branch = "baska";
    resolveConfirm(store().ui.confirm!.id, true);
    expect((await done).ok).toBe(false);
    expect(called("gitPush")).toEqual([]);
  });
});

describe("klasör ve dosya", () => {
  it("bilinmeyen klasörde sekme açmak soruluyor", async () => {
    h.answers.mcpResolvePath = () => Promise.reject(new Error("outside"));
    const done = call("open_tab", { cwd: "C:/gizli" }, "off");
    await vi.advanceTimersByTimeAsync(10);
    expect(store().ui.confirm?.code).toBe("C:/gizli");
    resolveConfirm(store().ui.confirm!.id, false);
    expect((await done).ok).toBe(false);
    expect(store().groups[0].tabs).toHaveLength(2);
  });

  it("dosya yolu açık sekmelerin klasörleriyle Rust'a gidiyor", async () => {
    h.answers.readTextFile = () => ({ text: "a\nb\nc", truncated: false, binary: false, size: 5 });
    const { text } = await call("read_file", { tab_id: "t1", path: "src/a.ts", offset: 2, limit: 1 });
    expect(text).toMatch(/^b\n\[more content/);
    const [roots, path] = called("mcpResolvePath")[0] as [string[], string];
    expect(roots).toEqual(["C:/work/t1", "C:/work/t2", "C:/work/t3"]);
    expect(path).toBe("C:/work/t1/src/a.ts");
  });

  it("reddedilen yol okunmuyor", async () => {
    h.answers.mcpResolvePath = () => Promise.reject("outside");
    expect(await call("read_file", { tab_id: "t1", path: "../x" })).toEqual({ ok: false, text: "outside" });
    expect(called("readTextFile")).toEqual([]);
  });

  it("git aracı değişiklik listesinde olmayan dosyayı açmıyor", async () => {
    h.answers.gitInfo = () => ({ branch: "main", root: "C:/work", changes: [] });
    expect((await call("git_diff", { tab_id: "t1", file: "../../.ssh/id" })).ok).toBe(false);
    expect(called("gitDiff")).toEqual([]);
  });
});

describe("durum ve ayarlar", () => {
  it("ortam değişkeninin adı görünüyor, değeri görünmüyor", async () => {
    useStore.setState({ groups: [group("g1", [tab("t1")], { env: { API_KEY: "cok-gizli" } })] });
    const { text } = await call("get_state");
    expect(text).toContain("API_KEY");
    expect(text).not.toContain("cok-gizli");
  });

  it("profillerin yolu ve ortamı ayar yanıtında yok", async () => {
    const profile = { id: "p", name: "PS", kind: "pwsh", shell: "C:/ps.exe", args: [], env: { K: "cok-gizli" } };
    useStore.setState({ settings: { ...store().settings, profiles: [profile] as never } });
    expect((await call("get_settings")).text).not.toContain("cok-gizli");
  });

  it.each([
    { behavior: { confirmCloseTab: "never" } },
    { behavior: { historyLimit: 1 } },
    { appearance: { scrollback: 100 } },
    { appearance: { theme: "yok" } },
    { appearance: { fontSize: "20" } },
    { behavior: { promptUserColor: "1;2;3\n" } },
  ])("%j reddediliyor", async (patch) => {
    const before = store().settings;
    expect((await call("update_settings", patch)).ok).toBe(false);
    expect(store().settings).toBe(before);
  });

  it("izinli ayar uygulanıyor", async () => {
    expect((await call("update_settings", { appearance: { fontSize: 18 } })).ok).toBe(true);
    expect(store().settings.appearance.fontSize).toBe(18);
  });
});

describe("komut", () => {
  /** Entegrasyonlu bir kabuk; komut `finish` çağrılınca bitiyor. */
  function shell(patch = {}) {
    const blocks: { id: string; startLine: number; endLine: number | null; running: boolean; exitCode: number | null; durationMs: number }[] = [];
    const session = {
      pid: 1, exited: false, running: false, integration: true, cwd: "C:/work/t1",
      term: { rows: 5, buffer: { active: { baseY: 0 } } },
      isLineBlank: () => false,
      readBlockText: (from: number, to: number | null) => `satır ${from}-${to}`,
      snapshotBlocks: () => blocks,
      inputSignals: () => ({ atPrompt: !session.running, altScreen: false }),
      readInputState: () => ({ prefix: "" }),
      sendKeys: vi.fn((data: string) => {
        if (!data.endsWith("\r")) return;
        session.running = true;
        blocks.push({ id: `b${blocks.length}`, startLine: 3, endLine: null, running: true, exitCode: null, durationMs: 0 });
      }),
      finish: (exitCode: number) => {
        session.running = false;
        Object.assign(blocks.at(-1)!, { running: false, exitCode, endLine: 7 });
      },
      ...patch,
    };
    sessions.set("t1", session as never);
    return session;
  }

  it("çıktıyı ve çıkış kodunu dönüyor", async () => {
    const session = shell();
    const done = call("run_command", { tab_id: "t1", command: "npm test" });
    await vi.advanceTimersByTimeAsync(300);
    expect(session.sendKeys).toHaveBeenCalledWith("npm test\r");
    session.finish(2);
    await vi.advanceTimersByTimeAsync(200);
    expect(JSON.parse((await done).text)).toMatchObject({ status: "finished", exit_code: 2, output: "satır 3-7" });
  });

  it("süren komutu istemcinin zaman aşımından önce bildiriyor", async () => {
    shell();
    const done = call("run_command", { tab_id: "t1", command: "npm start" });
    await vi.advanceTimersByTimeAsync(46_000);
    expect(JSON.parse((await done).text).status).toBe("running");
  });

  it("çalışan komutun üstüne yazmıyor", async () => {
    const session = shell({ running: true });
    expect((await call("run_command", { tab_id: "t1", command: "dir" })).ok).toBe(false);
    expect(session.sendKeys).not.toHaveBeenCalled();
  });

  it("meşgul sekmedeki komutu kullanıcıya sormadan reddediyor", async () => {
    shell({ running: true });
    const done = call("run_command", { tab_id: "t1", command: "dir" }, "ask");
    await tick();
    expect(store().ui.confirm).toBeNull();
    expect((await done).ok).toBe(false);
  });

  it("aynı anda gelen ikinci komut birincinin satırına karışmıyor", async () => {
    const session = shell({ sendKeys: vi.fn() });
    void call("run_command", { tab_id: "t1", command: "a" });
    await tick();
    expect((await call("run_command", { tab_id: "t1", command: "b" })).ok).toBe(false);
    expect(session.sendKeys).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
  });

  it("satır sonu taşıyan komut reddediliyor", async () => {
    const session = shell();
    expect((await call("run_command", { tab_id: "t1", command: "dir\rdel x" })).ok).toBe(false);
    expect(session.sendKeys).not.toHaveBeenCalled();
  });

  it("'her seferinde sor' komutu olduğu gibi gösteriyor; red çalıştırmıyor", async () => {
    const session = shell();
    const done = call("run_command", { tab_id: "t1", command: "rm -rf x" }, "ask");
    await tick();
    expect(store().ui.confirm).toMatchObject({ code: "rm -rf x", guarded: true });
    resolveConfirm(store().ui.confirm!.id, false);
    expect((await done).ok).toBe(false);
    expect(session.sendKeys).not.toHaveBeenCalled();
  });

  it("gönderilen metindeki gizli karakterler onayda görünüyor", async () => {
    shell();
    const done = call("send_input", { tab_id: "t1", text: "y\u0003\u202e" }, "ask");
    await tick();
    expect(store().ui.confirm?.code).toBe("y\\u0003\\u202e");
    resolveConfirm(store().ui.confirm!.id, false);
    await done;
  });
});
