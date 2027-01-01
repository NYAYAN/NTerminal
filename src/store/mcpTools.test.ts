// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CommandRun } from "../terminal/TerminalSession";
import type { Group } from "../types";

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
const { emptyMeta } = await import("../lib/agentMeta");
const { useAgents } = await import("./useAgents");
const { usePorts } = await import("./usePorts");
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
  it("grup sorulmadan silinmiyor", async () => {
    const done = call("delete_group", { group_id: "g2" });
    await tick();
    const request = store().ui.confirm!;
    expect(request.guarded).toBe(true);
    expect(request.detail).toContain("MCP");
    expect(called("mcpAttention")).toHaveLength(1);
    expect(store().groups).toHaveLength(2);
    resolveConfirm(request.id, true);
    expect((await done).ok).toBe(true);
    expect(store().groups.map((g) => g.id)).toEqual(["g1"]);
  });

  it("sekme, içinde komut çalışsa ve kapatma onayı açık olsa da sorulmadan kapanıyor", async () => {
    // BİLDİRİLEN: "pc başında olmadan telefondan da işlem yapıyorum, sekmeler
    // açık kalıyor, silemiyorum."
    const { settings } = store();
    useStore.setState({
      settings: { ...settings, behavior: { ...settings.behavior, confirmCloseTab: "always" } },
      running: { t1: true },
    });
    expect(await call("close_tab", { tab_id: "t1" })).toMatchObject({ ok: true });
    expect(store().ui.confirm).toBeNull();
    expect(called("mcpAttention")).toEqual([]);
    expect(store().groups[0].tabs.map((x) => x.id)).toEqual(["t2"]);
  });

  it("yanıt gelmezse reddediliyor ve pencere kapanıyor", async () => {
    const done = call("delete_group", { group_id: "g2" });
    await vi.advanceTimersByTimeAsync(CONFIRM_MS + 1);
    const { ok, text } = await done;
    expect(ok).toBe(false);
    expect(text).toContain("declined");
    expect(store().ui.confirm).toBeNull();
    expect(store().groups).toHaveLength(2);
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

  it("git'i duraklatılmış depoda hiçbir git aracı koşmuyor, sebebi söyleniyor", async () => {
    h.answers.gitInfo = () => ({ branch: "", root: "C:/work", changes: [], untrusted: true, untrustedKeys: ["diff.external"] });
    for (const [tool, args] of [
      ["git_status", {}],
      ["git_diff", { file: "a.txt" }],
      ["git_stage", {}],
      ["git_commit", { message: "x" }],
      ["git_push", {}],
      ["git_stash", { action: "push" }],
      ["git_stash_drop", { id: "s1" }],
      ["git_revert", { file: "a.txt" }],
    ] as const) {
      const { ok, text } = await call(tool, { tab_id: "t1", ...args });
      expect(ok, tool).toBe(false);
      expect(text, tool).toContain("Git is paused");
    }
    expect(store().ui.confirm).toBeNull();
    for (const name of ["gitOutgoing", "gitStashes", "gitDiff", "gitStage", "gitCommit", "gitPush", "gitRevert"]) {
      expect(called(name), name).toEqual([]);
    }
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

  it("sekmenin ve grubun bildirimi kapatılabiliyor, durumda görünüyor", async () => {
    await call("update_tab", { tab_id: "t1", muted: true });
    await call("update_group", { group_id: "g2", muted: true });
    const { groups } = JSON.parse((await call("get_state")).text) as { groups: Group[] };
    expect(groups.map((g) => g.muted)).toEqual([false, true]);
    expect(groups[0].tabs.map((t) => t.muted)).toEqual([true, false]);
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

describe("session grupları", () => {
  const session = (id: string, folder: string, patch = {}) => ({
    tool: "claude", id, title: id, cwd: folder, folderKey: folder, root: folder, rootKey: folder,
    branch: null, createdAt: 0, updatedAt: 0, origin: "terminal", open: null, activity: null, missing: false,
    ...patch,
  });
  const meta = () => useAgents.getState().meta;
  const json = async (tool: string, args = {}) => JSON.parse((await call(tool, args)).text);

  beforeEach(() => {
    const scan = { revision: "1", tools: ["claude"], folders: [], sessions: [session("a", "c:/x"), session("b", "c:/x"), session("c", "c:/y")] };
    h.answers.agentSessions = () => null;
    useAgents.setState({ meta: emptyMeta(), loaded: true, scan: scan as never, runs: {} });
  });

  it("grup açılıyor, sessionlar taşınıyor ve listelerde görünüyor", async () => {
    const { id } = await json("create_session_group", { folder: "c:/x", name: " Tasarım " });
    expect(await json("move_sessions", { sessions: ["claude:a", "claude:b"], group_id: id })).toEqual({ moved: 2 });
    expect(await json("list_session_folders")).toMatchObject({
      main_groups: [],
      folders: [
        { folder: "c:/x", main_group_id: null, sessions: 2, groups: [{ id, name: "Tasarım", sessions: 2 }] },
        { folder: "c:/y", groups: [] },
      ],
    });
    expect(await json("list_sessions", { folder: "c:/x" })).toMatchObject([{ group_id: id }, { group_id: id }]);
    expect(called("agentMetaSave").at(-1)).toEqual([meta()]);

    await call("move_sessions", { sessions: ["claude:a"], group_id: "" });
    expect(Object.keys(meta().members)).toEqual(["claude:b"]);
  });

  it("aynı adla ikinci kez istenen grup kopyalanmıyor", async () => {
    const first = await json("create_session_group", { folder: "c:/x", name: "G" });
    expect(await json("create_session_group", { folder: "c:/x", name: "G" })).toEqual({ id: first.id, existing: true });
    expect((await json("create_session_group", { folder: "c:/y", name: "G" })).id).not.toBe(first.id);
  });

  it("alt grup açılıyor, listede üst grubu yazıyor; silinince sessionı üstüne geçiyor", async () => {
    const top = await json("create_session_group", { folder: "c:/x", name: "JIRA" });
    const kid = await json("create_session_group", { folder: "c:/x", name: "ŞA", parent_id: top.id });
    // Aynı ad yalnızca aynı yerdeyse aynı grup.
    expect(await json("create_session_group", { folder: "c:/x", name: "ŞA", parent_id: top.id })).toEqual({ id: kid.id, existing: true });
    expect((await json("create_session_group", { folder: "c:/x", name: "ŞA" })).id).not.toBe(kid.id);
    await call("move_sessions", { sessions: ["claude:a"], group_id: kid.id });
    expect((await json("list_session_folders")).folders[0].groups).toMatchObject([
      { id: top.id, parent_id: null, sessions: 0 },
      { id: kid.id, parent_id: top.id, sessions: 1 },
      { name: "ŞA", parent_id: null },
    ]);

    const done = call("delete_session_group", { id: kid.id });
    await tick();
    expect(store().ui.confirm?.message).toContain('"JIRA" grubuna geçer');
    resolveConfirm(store().ui.confirm!.id, true);
    expect((await done).ok).toBe(true);
    expect(meta().members).toEqual({ "claude:a": top.id });
  });

  it("alt grup yalnızca aynı klasördeki bir grubun altına", async () => {
    const top = await json("create_session_group", { folder: "c:/x", name: "JIRA" });
    for (const args of [{ folder: "c:/y", parent_id: top.id }, { folder: "c:/x", parent_id: "yok" }]) {
      expect((await call("create_session_group", { ...args, name: "ŞA" })).ok).toBe(false);
    }
    expect(Object.values(meta().groups).flat()).toHaveLength(1);
  });

  it("bilinmeyen session varsa hiçbiri taşınmıyor", async () => {
    const { id } = await json("create_session_group", { folder: "c:/x", name: "G" });
    expect((await call("move_sessions", { sessions: ["claude:a", "claude:yok"], group_id: id })).ok).toBe(false);
    expect(meta().members).toEqual({});
  });

  it("grup sorulmadan silinmiyor; sessionlar kalıyor", async () => {
    const { id } = await json("create_session_group", { folder: "c:/x", name: "G" });
    await call("move_sessions", { sessions: ["claude:a"], group_id: id });
    const done = call("delete_session_group", { id });
    await tick();
    expect(store().ui.confirm?.guarded).toBe(true);
    expect(meta().members).toEqual({ "claude:a": id });
    resolveConfirm(store().ui.confirm!.id, true);
    expect((await done).ok).toBe(true);
    expect(meta().members).toEqual({});
    expect(await json("list_sessions")).toHaveLength(3);
  });

  it("gizlenen klasör listede kalıyor, geri açılabiliyor", async () => {
    await call("update_session_folder", { folder: "c:/x", name: "Proje", favorite: true, hidden: true });
    expect((await json("list_session_folders")).folders[0]).toMatchObject({ name: "Proje", favorite: true, hidden: true });
    await call("update_session_folder", { folder: "c:/x", hidden: false });
    expect(meta().boardFolders["c:/x"]).toEqual({ name: "Proje", favorite: true });
  });

  it("klasörler ana grupta toplanıyor; aynı ad ikinci grubu açmıyor", async () => {
    const { id } = await json("create_main_group", { name: "Scratch", folders: ["c:/x"] });
    expect(await json("create_main_group", { name: " Scratch ", folders: ["c:/y"] })).toEqual({ id, existing: true });
    expect(await json("list_session_folders")).toMatchObject({
      main_groups: [{ id, name: "Scratch" }],
      folders: [{ folder: "c:/x", main_group_id: id }, { folder: "c:/y", main_group_id: id }],
    });
    await call("rename_main_group", { id, name: "Denemeler" });
    expect(meta().mainGroups).toMatchObject([{ id, name: "Denemeler" }]);
  });

  it("bilinmeyen klasör ya da ana grup varsa hiçbir şey değişmiyor", async () => {
    const before = meta();
    expect((await call("create_main_group", { name: "S", folders: ["c:/x", "c:/yok"] })).ok).toBe(false);
    expect((await call("update_session_folder", { folder: "c:/x", name: "Ad", main_group_id: "yok" })).ok).toBe(false);
    expect((await call("rename_main_group", { id: "yok", name: "x" })).ok).toBe(false);
    expect(meta()).toBe(before);
  });

  it("klasör ana gruba tek başına da giriyor ve çıkıyor", async () => {
    const { id } = await json("create_main_group", { name: "Ana" });
    await call("update_session_folder", { folder: "c:/y", name: "Yeni", main_group_id: id });
    expect(meta().boardFolders["c:/y"]).toEqual({ name: "Yeni", main: id });
    await call("update_session_folder", { folder: "c:/y", favorite: true });
    expect(meta().boardFolders["c:/y"].main).toBe(id);
    await call("update_session_folder", { folder: "c:/y", main_group_id: "" });
    expect(meta().boardFolders["c:/y"]).toEqual({ name: "Yeni", favorite: true });
  });

  it("ana grup sorulmadan silinmiyor; klasörler kalıyor", async () => {
    const { id } = await json("create_main_group", { name: "Ana", folders: ["c:/x"] });
    const done = call("delete_main_group", { id });
    await tick();
    expect(store().ui.confirm?.guarded).toBe(true);
    expect(meta().mainGroups).toHaveLength(1);
    resolveConfirm(store().ui.confirm!.id, true);
    expect((await done).ok).toBe(true);
    expect(await json("list_session_folders")).toMatchObject({ main_groups: [], folders: [{ main_group_id: null }, {}] });
  });

  it("renk veriliyor, boş renk kaldırıyor, renk olmayan reddediliyor", async () => {
    const { id: main } = await json("create_main_group", { name: "Ana" });
    const { id: group } = await json("create_session_group", { folder: "c:/x", name: "G" });
    const paint = (color: string) =>
      Promise.all([
        call("rename_main_group", { id: main, color }),
        call("rename_session_group", { id: group, color }),
        call("update_session_folder", { folder: "c:/x", color }),
      ]);
    const colors = async () => {
      const { main_groups, folders } = await json("list_session_folders");
      return [main_groups[0].color, folders[0].groups[0].color, folders[0].color];
    };
    await paint("#ff8800");
    expect(await colors()).toEqual(["#ff8800", "#ff8800", "#ff8800"]);
    expect((await paint("kırmızı")).map(({ ok }) => ok)).toEqual([false, false, false]);
    expect(await colors()).toEqual(["#ff8800", "#ff8800", "#ff8800"]);
    await paint("");
    expect(await colors()).toEqual([null, null, null]);
    expect((await json("list_session_folders")).main_groups).toMatchObject([{ name: "Ana" }]);
  });

  it("session sorulmadan silinmiyor; açık olan atlanıyor", async () => {
    h.answers.agentDelete = ((refs: unknown) => refs) as never;
    const { scan } = useAgents.getState();
    const [a, b, c] = scan!.sessions;
    useAgents.setState({ scan: { ...scan!, sessions: [a, { ...b, open: { pid: 1 } } as never, c] } });

    const refused = call("delete_sessions", { sessions: ["claude:a"] });
    await tick();
    expect(store().ui.confirm).toMatchObject({ guarded: true, danger: true });
    resolveConfirm(store().ui.confirm!.id, false);
    expect((await refused).ok).toBe(false);
    expect(called("agentDelete")).toEqual([]);

    const done = json("delete_sessions", { sessions: ["claude:a", "claude:b"] });
    await tick();
    resolveConfirm(store().ui.confirm!.id, true);
    expect(await done).toEqual({ deleted: ["claude:a"] });
    expect(called("agentDelete")).toEqual([[[{ tool: "claude", id: "a" }]]]);

    expect((await call("delete_sessions", { sessions: ["claude:b"] })).text).toContain("open");
    expect((await call("delete_sessions", { sessions: ["claude:c", "claude:yok"] })).ok).toBe(false);
    expect(called("agentDelete")).toHaveLength(1);
  });

  it("ad veriliyor, boş ad geri alıyor", async () => {
    await call("rename_session", { session: "claude:a", name: "Fatura" });
    expect(await json("list_sessions", { query: "fatura" })).toMatchObject([{ key: "claude:a", name: "Fatura" }]);
    await call("rename_session", { session: "claude:a", name: "" });
    expect(meta().names).toEqual({});
  });

  it("düzen diskten okunmadan değişiklik yapılmıyor", async () => {
    useAgents.setState({ loaded: false });
    expect((await call("rename_session", { session: "claude:a", name: "x" })).ok).toBe(false);
    expect(meta().names).toEqual({});
  });
});

/** Entegrasyonlu bir kabuk; komut `finish` çağrılınca bitiyor. */
function shell(patch = {}, id = "t1") {
  const runs: CommandRun[] = [];
  const watchers = new Set<() => void>();
  const session = {
    pid: 1, exited: false, running: false, integration: true, starting: false, lastOutputAt: 0, cwd: `C:/work/${id}`,
    term: { rows: 5, buffer: { active: { baseY: 0 } } },
    isLineBlank: () => false,
    readBlockText: () => "ekran",
    commandRuns: () => runs.map((run) => ({ ...run })),
    commandOutput: (run: string) => `çıktı ${run}`,
    runPorts: () => [],
    onRunChange: (watch: () => void) => {
      watchers.add(watch);
      return () => void watchers.delete(watch);
    },
    inputSignals: () => ({ atPrompt: !session.running, altScreen: false }),
    readInputState: () => ({ prefix: "" }),
    sendKeys: vi.fn(),
    submitCommand: vi.fn((command: string) => session.begin(command)),
    begin(command: string) {
      session.running = true;
      runs.push({ id: `${id}:${runs.length}`, command, exitCode: null, durationMs: null, ended: false, prompts: 0 });
      session.changed();
    },
    finish(exitCode: number | null, ended = true, prompts = 1) {
      session.running = false;
      Object.assign(runs.at(-1)!, { exitCode, durationMs: 5, ended, prompts });
      session.changed();
    },
    changed: () => [...watchers].forEach((watch) => watch()),
    ...patch,
  };
  sessions.set(id, session as never);
  return session;
}

/** Çağrıyı başlatır; `now()` yanıtı, gelmediyse `null`. */
function start(tool: string, args: Record<string, unknown>) {
  let answer: { ok: boolean; text: string } | null = null;
  void call(tool, args).then((r) => (answer = r));
  return { now: () => answer && (answer.ok ? JSON.parse(answer.text) : answer.text) };
}

describe("portlar ve projeler", () => {
  const PATH = "C:/work/t1";
  const run = vi.fn(() => "t9");
  const stop = vi.fn(async () => true);
  const json = async (tool: string, args = {}) => JSON.parse((await call(tool, args)).text);

  beforeEach(() => {
    vi.clearAllMocks();
    const port = { exposed: false, pid: 1, process: "node", folder: null, own: false, system: false };
    h.answers.openPorts = () => [
      { ...port, port: 80, tabId: null },
      { ...port, port: 1453, tabId: "t1" },
    ];
    h.answers.projectsScan = () => [
      { path: PATH, commands: ["npm run start", "npm run build", "npm run lint"], sources: [0] },
    ];
    usePorts.setState({ ports: null, projects: null, run, stop });
  });

  it("sekmelerin portları önce; proje komutları ve çalıştığı sekmeyle", async () => {
    expect((await json("list_ports")).map((p: { port: number }) => p.port)).toEqual([1453, 80]);
    const project = { path: PATH, group_id: "g1", start: ["npm run start"], build: ["npm run build"] };
    expect(await json("list_projects")).toMatchObject([{ ...project, running: null }]);
    useStore.setState({ running: { t1: true } });
    store().updateTab("t1", { lastCommand: "npm run start" });
    expect(await json("list_projects")).toMatchObject([
      { ...project, running: { tab_id: "t1", command: "npm run start", ports: [1453] } },
    ]);
  });

  it("başlatmak ilk komutu, 'sor' seçiliyse komutu göstererek", async () => {
    const done = call("run_project", { path: "c:\\work\\t1", action: "start" }, "ask");
    await vi.advanceTimersByTimeAsync(10);
    expect(store().ui.confirm).toMatchObject({ code: "npm run start", guarded: true });
    expect(run).not.toHaveBeenCalled();
    resolveConfirm(store().ui.confirm!.id, true);
    expect(JSON.parse((await done).text)).toEqual({ tab_id: "t9" });
    expect(run).toHaveBeenCalledExactlyOnceWith({ path: PATH, groupId: "g1" }, "npm run start");
  });

  it("projenin olmayan komut, bilinmeyen proje ve çalışan projeyi yeniden başlatmak yok", async () => {
    for (const args of [
      { path: PATH, action: "start", command: "rm -rf /" },
      { path: "C:/baska", action: "start" },
      { path: PATH, action: "stop" },
    ]) {
      expect((await call("run_project", args, "ask")).ok).toBe(false);
    }
    useStore.setState({ running: { t1: true } });
    store().updateTab("t1", { lastCommand: "npm run start" });
    expect((await call("run_project", { path: PATH, action: "start" })).text).toContain("already running");
    expect(run).not.toHaveBeenCalled();
    expect(await call("run_project", { path: PATH, action: "stop" })).toEqual({ ok: true, text: "Stopped." });
    expect(stop).toHaveBeenCalledExactlyOnceWith("t1");
  });

  it("derlemenin sonucu bekleniyor; durdurulan sunucunun komutu sonuç sayılmıyor", async () => {
    const session = shell();
    session.begin("npm run start");
    useStore.setState({ running: { t1: true } });
    store().updateTab("t1", { lastCommand: "npm run start" });
    const build = vi.fn(() => "t1");
    usePorts.setState({ build });
    const done = start("run_project", { path: PATH, action: "build" });
    await vi.advanceTimersByTimeAsync(100);
    expect(build).toHaveBeenCalledTimes(1);
    session.finish(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(done.now()).toBeNull();
    session.begin("npm run build");
    session.finish(0);
    await tick();
    expect(done.now()).toMatchObject({ tab_id: "t1", status: "finished", exit_code: 0, output: "çıktı t1:1" });
  });
});

describe("komut", () => {
  /*
   * BİLDİRİLEN: "nterminal mcp ile bağlanıp iş yapıldıktan sonra claude veya
   * codex işlemin bittiğini anlamıyor gibi veya gecikme var gibi."
   */
  it("komut biter bitmez çıktıyı ve çıkış kodunu dönüyor", async () => {
    const session = shell();
    const done = start("run_command", { tab_id: "t1", command: "npm test" });
    await tick();
    expect(session.submitCommand).toHaveBeenCalledExactlyOnceWith("npm test");
    expect(done.now()).toBeNull();
    session.finish(2);
    await tick();
    expect(done.now()).toEqual({ status: "finished", exit_code: 2, duration_ms: 5, output: "çıktı t1:0" });
  });

  it("süren komutu istemcinin zaman aşımından önce bildiriyor; bitişini wait_command veriyor", async () => {
    const session = shell();
    const first = start("run_command", { tab_id: "t1", command: "npm start" });
    await vi.advanceTimersByTimeAsync(46_000);
    expect(first.now()).toMatchObject({ status: "running", note: expect.stringContaining("wait_command") });

    const second = start("wait_command", { tab_id: "t1" });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(second.now()).toBeNull();
    session.finish(0);
    await tick();
    const finished = { status: "finished", command: "npm start", exit_code: 0 };
    expect(second.now()).toMatchObject(finished);
    // Bitmiş komut beklenmiyor.
    const third = start("wait_command", { tab_id: "t1" });
    await tick();
    expect(third.now()).toMatchObject(finished);
  });

  it("wait_command süresi dolunca yeniden çağrılmayı istiyor", async () => {
    shell().begin("npm start");
    const waiting = start("wait_command", { tab_id: "t1", timeout_seconds: 3 });
    await vi.advanceTimersByTimeAsync(3000);
    expect(waiting.now()).toMatchObject({ status: "running", command: "npm start" });
  });

  it("quiet_seconds: bitmeyen program susunca dönüyor, yazdıkça bekliyor", async () => {
    const session = shell();
    session.begin("ssh sunucu");
    const waiting = start("wait_command", { tab_id: "t1", quiet_seconds: 2 });
    await vi.advanceTimersByTimeAsync(1500);
    session.lastOutputAt = Date.now();
    await vi.advanceTimersByTimeAsync(1500);
    expect(waiting.now()).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(waiting.now()).toMatchObject({ status: "quiet", output: "ekran" });
  });

  it("çıkış kodu bildirmeyen kabukta bitiş doğrulanıyor: toplu iş dosyasının satırı istem değil", async () => {
    const session = shell();
    const done = start("run_command", { tab_id: "t1", command: "derle.bat" });
    await tick();
    session.finish(null);
    // Satırın kalanı işaretlerin hemen arkasından geliyor.
    await vi.advanceTimersByTimeAsync(20);
    session.finish(null, false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(done.now()).toBeNull();
    // Yüklü makine: sonraki satırın kalanı 250 ms'den geç geliyor, ardından bir istem daha.
    session.finish(null, true, 2);
    await vi.advanceTimersByTimeAsync(1500);
    session.finish(null, true, 3);
    await vi.advanceTimersByTimeAsync(1990);
    expect(done.now()).toBeNull();
    // Son istemden sayılıyor; ona kadar geçen süre üstüne eklenmiyor.
    await vi.advanceTimersByTimeAsync(20);
    expect(done.now()).toMatchObject({ status: "finished", exit_code: null, note: expect.any(String) });
  });

  it("durmadan istem yazan toplu iş dosyası süreyi aşmıyor", async () => {
    const session = shell();
    // İstemde beklerken susması da "program sustu" değil (`quiet_seconds`).
    const done = start("run_command", { tab_id: "t1", command: "uzun.bat", timeout_seconds: 10, quiet_seconds: 1 });
    await tick();
    for (let prompts = 2; prompts <= 7; prompts++) {
      session.finish(null, true, prompts);
      await vi.advanceTimersByTimeAsync(1500);
    }
    expect(done.now()).toBeNull();
    session.finish(null, true, 8);
    await vi.advanceTimersByTimeAsync(1100);
    expect(done.now()).toMatchObject({ status: "running", note: expect.stringContaining("wait_command") });
  });

  it("kabuğun başlatmadığı komut için sonuna kadar beklemiyor", async () => {
    const session = shell({ submitCommand: vi.fn() });
    const done = start("run_command", { tab_id: "t1", command: 'echo "a' });
    // Yankı gelmediyse kabuk komutu okumadı bile: bekleniyor.
    await vi.advanceTimersByTimeAsync(20_000);
    expect(done.now()).toBeNull();
    session.lastOutputAt = Date.now();
    await vi.advanceTimersByTimeAsync(1000);
    expect(done.now()).toMatchObject({ status: "not_started", note: expect.stringContaining("quote") });
  });

  it("komut sürerken kapanan kabuğu bildiriyor", async () => {
    const session = shell();
    const done = start("run_command", { tab_id: "t1", command: "exit" });
    await tick();
    session.exited = true;
    session.changed();
    await tick();
    expect(done.now()).toMatchObject({ status: "shell_ended" });
  });

  it("geç açılan kabuk, bitişi bildirmeyen kabuk sayılmıyor", async () => {
    // Yüklü makinede ilk istem 5 saniyeyi geçiyor, iddia o sırada çekilmiş oluyor.
    const session = shell({ integration: false, starting: true, inputSignals: () => ({ atPrompt: session.integration, altScreen: false }) });
    const done = start("run_command", { tab_id: "t1", command: "npm test" });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(session.submitCommand).not.toHaveBeenCalled();
    Object.assign(session, { integration: true, starting: false });
    await vi.advanceTimersByTimeAsync(200);
    expect(session.submitCommand).toHaveBeenCalledTimes(1);
    session.finish(0);
    await tick();
    expect(done.now()).toMatchObject({ status: "finished", exit_code: 0 });
  });

  it("bitişi bildirmeyen kabukta ekran susunca dönüyor; beklemek quiet_seconds istiyor", async () => {
    const session = shell({ integration: false });
    const done = start("run_command", { tab_id: "t1", command: "ls" });
    await vi.advanceTimersByTimeAsync(1600);
    expect(session.sendKeys).toHaveBeenCalledWith("ls\r");
    expect(done.now()).toMatchObject({ status: "sent", output: "ekran" });
    expect(await call("wait_command", { tab_id: "t1" })).toMatchObject({ ok: false, text: expect.stringContaining("quiet_seconds") });
    const waiting = start("wait_command", { tab_id: "t1", quiet_seconds: 1 });
    await vi.advanceTimersByTimeAsync(1100);
    expect(waiting.now()).toMatchObject({ status: "quiet" });
  });

  it("read_output komutun sürüp sürmediğini de söylüyor", async () => {
    const session = shell();
    const state = async () => JSON.parse((await call("read_output", { tab_id: "t1" })).text);
    expect(await state()).toEqual({ status: "idle", output: "ekran" });
    expect(JSON.parse((await call("wait_command", { tab_id: "t1" })).text).status).toBe("idle");
    session.begin("npm test");
    expect(await state()).toMatchObject({ status: "running", command: "npm test" });
    session.finish(1);
    expect(await state()).toMatchObject({ status: "finished", exit_code: 1 });
  });

  it("send_input istemde komut başlatıyor, çalışan programa yalnızca yazıyor", async () => {
    const session = shell();
    expect((await call("send_input", { tab_id: "t1", text: "python" })).text).toContain("wait_command");
    expect(session.submitCommand).toHaveBeenCalledExactlyOnceWith("python");
    expect(await call("send_input", { tab_id: "t1", text: "print(1)" })).toEqual({ ok: true, text: "Sent." });
    expect(session.sendKeys).toHaveBeenCalledExactlyOnceWith("print(1)\r");
    session.finish(0);
    expect((await call("send_input", { tab_id: "t1", text: "" })).text).toBe("Sent.");
    expect(session.submitCommand).toHaveBeenCalledTimes(1);

    const unfinished = shell({ submitCommand: vi.fn() });
    let text = "";
    void call("send_input", { tab_id: "t1", text: "cat <<SON" }).then((r) => (text = r.text));
    await vi.advanceTimersByTimeAsync(1500);
    expect(unfinished.submitCommand).toHaveBeenCalledTimes(1);
    expect(text).toContain("not started");
  });

  it("çalışan komutun üstüne yazmıyor", async () => {
    const session = shell({ running: true });
    expect((await call("run_command", { tab_id: "t1", command: "dir" })).ok).toBe(false);
    expect(session.submitCommand).not.toHaveBeenCalled();
  });

  it("meşgul sekmedeki komutu kullanıcıya sormadan reddediyor", async () => {
    shell({ running: true });
    const done = call("run_command", { tab_id: "t1", command: "dir" }, "ask");
    await tick();
    expect(store().ui.confirm).toBeNull();
    expect((await done).ok).toBe(false);
  });

  it("aynı anda gelen ikinci komut birincinin satırına karışmıyor", async () => {
    const session = shell({ submitCommand: vi.fn() });
    void call("run_command", { tab_id: "t1", command: "a" });
    await tick();
    expect((await call("run_command", { tab_id: "t1", command: "b" })).ok).toBe(false);
    expect(session.submitCommand).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
  });

  it("satır sonu taşıyan komut reddediliyor", async () => {
    const session = shell();
    expect((await call("run_command", { tab_id: "t1", command: "dir\rdel x" })).ok).toBe(false);
    expect(session.submitCommand).not.toHaveBeenCalled();
  });

  it("'her seferinde sor' komutu olduğu gibi gösteriyor; red çalıştırmıyor", async () => {
    const session = shell();
    const done = call("run_command", { tab_id: "t1", command: "rm -rf x" }, "ask");
    await tick();
    expect(store().ui.confirm).toMatchObject({ code: "rm -rf x", guarded: true });
    resolveConfirm(store().ui.confirm!.id, false);
    expect((await done).ok).toBe(false);
    expect(session.submitCommand).not.toHaveBeenCalled();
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
