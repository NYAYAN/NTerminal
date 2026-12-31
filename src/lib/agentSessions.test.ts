import { describe, expect, it } from "vitest";

import type { AgentFolder, AgentSession, Group } from "../types";
import { emptyMeta, type AgentLink } from "./agentMeta";
import {
  groupProjects,
  isHiddenAppSession,
  matchRuns,
  recentSessions,
  sessionOwners,
  sessionsOfGroup,
  shownTool,
  splitByGroup,
  toolCounts,
  type AgentRun,
} from "./agentSessions";

/**
 * "Sessions" bölümünün kuralları.
 *
 * İSTEK: "sıralama her zaman en son session en üstte olmalı, yerleri
 * değişmemeli … son çalıştırılan 5 session … o projeye bağlı grup altındaki
 * sessionları görmeliyim, sessionlar karışmamalı."
 */

/** `/w/app/api` gibi bir yol; projesi `/w/<ilk klasör>`. `/w` proje değil. */
function folder(path: string): AgentFolder {
  const [, , project] = path.split("/");
  const root = project ? `/w/${project}` : null;
  return { path, folderKey: path, root, rootKey: root };
}

function session(id: string, cwd: string, patch: Partial<AgentSession> = {}): AgentSession {
  const at = folder(cwd);
  return {
    tool: "claude",
    id,
    title: id,
    cwd,
    folderKey: at.folderKey,
    root: at.root,
    rootKey: at.rootKey,
    branch: null,
    createdAt: 0,
    updatedAt: 0,
    origin: "terminal",
    open: null,
    activity: null,
    missing: false,
    ...patch,
  };
}

function group(id: string, tabs: string[], defaultCwd: string | null = null): Group {
  return {
    id,
    name: id,
    color: null,
    icon: null,
    collapsed: false,
    favorite: false,
    ungrouped: false,
    defaultProfileId: null,
    defaultCwd,
    env: {},
    activeTabId: null,
    tabs: tabs.map((cwd, i) => ({
      id: `${id}-${i}`,
      title: "",
      customTitle: null,
      profileId: "p",
      cwd,
      createdAt: 0,
      lastActiveAt: 0,
      hasScrollback: false,
      lastCommand: null,
      locked: false,
    })),
  };
}

function owners(
  target: AgentSession,
  groups: Group[],
  links: Record<string, AgentLink> = {},
  sessions: AgentSession[] = [],
  chosen: Record<string, string> = {},
): string[] {
  const folders = new Map(
    groups
      .flatMap((g) => [g.defaultCwd, ...g.tabs.map((t) => t.cwd)])
      .concat(Object.values(chosen))
      .filter((path) => path !== null)
      .map((path) => [path, folder(path)]),
  );
  return sessionOwners(target, groupProjects(groups, folders, sessions, links, chosen), links);
}

describe("oturum hangi grupta", () => {
  const app = group("app", ["/w/app"]);
  const web = group("web", ["/w/web"]);

  it("projeler karışmıyor", () => {
    expect(owners(session("a", "/w/app"), [app, web])).toEqual(["app"]);
    expect(owners(session("b", "/w/web/src"), [app, web])).toEqual(["web"]);
    // Hiçbir grubun projesi değil: hiçbirinde görünmüyor.
    expect(owners(session("c", "/w/baska"), [app, web])).toEqual([]);
  });

  it("adı benzeyen klasör aynı proje değil", () => {
    expect(owners(session("a", "/w/app-eski"), [app])).toEqual([]);
  });

  it("projesi olmayan klasörün oturumu yalnızca çalıştırıldığı grupta", () => {
    const genel = group("genel", ["/w"]);
    const evde = session("a", "/w");
    expect(owners(evde, [genel, app])).toEqual([]);
    expect(owners(evde, [genel, app], { "claude:a": { group: "app", at: 1 } })).toEqual(["app"]);
  });

  it("bir sekmede çalıştırıldıysa klasörü değil o sekmenin grubu geçerli", () => {
    const links = { "claude:a": { group: "web", at: 1 } };
    expect(owners(session("a", "/w/app"), [app, web], links)).toEqual(["web"]);
    // Silinmiş gruba bağlı oturum kaybolmuyor, projesine dönüyor.
    const eski = { "claude:a": { group: "silinmis", at: 1 } };
    expect(owners(session("a", "/w/app"), [app, web], eski)).toEqual(["app"]);
  });

  it("tek depoda iki grup: oturumun klasörüne yakın olan", () => {
    const api = group("api", ["/w/mono/apps/api"]);
    const ui = group("ui", ["/w/mono/apps/ui"]);
    expect(owners(session("a", "/w/mono/apps/api"), [api, ui])).toEqual(["api"]);
    expect(owners(session("b", "/w/mono/apps/ui/src"), [api, ui])).toEqual(["ui"]);
    // Kökte açılmış: ikisine de aynı uzaklıkta, ikisinde de var.
    expect(owners(session("c", "/w/mono"), [api, ui])).toEqual(["api", "ui"]);
  });

  it("bir sekmenin başka projeye uğraması o projenin oturumlarını almıyor", () => {
    const ziyaret = group("web", ["/w/web", "/w/app"]);
    const sahibi = group("app", ["/w/app", "/w/app"]);
    expect(owners(session("a", "/w/app"), [ziyaret, sahibi])).toEqual(["app"]);
    // Grubun varsayılan klasörü, kaç sekme uğrarsa uğrasın, daha güçlü.
    const ayarli = group("app", ["/w/diger"], "/w/app");
    const kalabalik = group("web", ["/w/app", "/w/app", "/w/app"]);
    expect(owners(session("a", "/w/app"), [kalabalik, ayarli])).toEqual(["app"]);
  });

  it("sekmesi kapanmış grupta geçmiş çalıştırmalar projeyi hatırlatıyor", () => {
    const eski = session("eski", "/w/app");
    const links = { "claude:eski": { group: "bos", at: 1 } };
    const bos = group("bos", []);
    expect(owners(session("yeni", "/w/app"), [bos, web], links, [eski])).toEqual(["bos"]);
  });
});

/**
 * BİLDİRİLEN (0.4.19): sekmeler `Portal/Web` ve `Portal/Api` depolarında, Claude
 * ise depo olmayan `Portal`da çalıştırılıyor; 266 oturumun hiçbiri grupta
 * görünmüyordu. İSTEK: "ana klasörü seçtirmeyi sağlayabiliriz kullanıcıya".
 */
describe("seçilen ana klasör", () => {
  const app = group("app", ["/w/app"]);
  const web = group("web", ["/w/web"]);
  const sec = (target: AgentSession, chosen: Record<string, string>, links = {}) =>
    owners(target, [app, web], links, [], chosen);

  it("klasörün kendisindeki ve altındaki oturumlar geliyor", () => {
    // `/w`nin projesi yok (`rootKey` null), `/w/baska` hiçbir grubun değil.
    expect(sec(session("a", "/w"), {})).toEqual([]);
    expect(sec(session("a", "/w"), { app: "/w" })).toEqual(["app"]);
    expect(sec(session("b", "/w/baska/src"), { app: "/w" })).toEqual(["app"]);
  });

  it("başka grubun projesini ve çalıştırılmış oturumunu almıyor", () => {
    expect(sec(session("a", "/w/web/src"), { app: "/w" })).toEqual(["web"]);
    const links = { "claude:b": { group: "web", at: 1 } };
    expect(sec(session("b", "/w"), { app: "/w" }, links)).toEqual(["web"]);
  });

  it("adı benzeyen komşu klasör dışarıda, iç içe seçimde yakın olan", () => {
    expect(sec(session("a", "/w/baska-eski"), { app: "/w/baska" })).toEqual([]);
    expect(sec(session("b", "/w/baska/src"), { app: "/w", web: "/w/baska" })).toEqual(["web"]);
    expect(sec(session("c", "/x/y"), { app: "/" })).toEqual(["app"]);
  });

  it("aynı projede sekmesi olan gruptan güçlü", () => {
    expect(sec(session("a", "/w/web"), { app: "/w/web" })).toEqual(["app"]);
  });
});

describe("sıra", () => {
  const app = group("app", ["/w/app"]);
  const projects = (sessions: AgentSession[], links = {}) =>
    groupProjects([app], new Map([["/w/app", folder("/w/app")]]), sessions, links);

  const eski = session("eski", "/w/app", { createdAt: 100, updatedAt: 900 });
  const orta = session("orta", "/w/app", { createdAt: 200, updatedAt: 210 });
  const yeni = session("yeni", "/w/app", { createdAt: 300, updatedAt: 310 });
  const ids = (list: AgentSession[]) => list.map((s) => s.id);

  it("listede en son AÇILAN üstte; sürdürmek yerini değiştirmiyor", () => {
    const hepsi = [orta, eski, yeni];
    expect(ids(sessionsOfGroup("app", hepsi, projects(hepsi), {}))).toEqual([
      "yeni",
      "orta",
      "eski",
    ]);
    const surduruldu = [orta, { ...eski, updatedAt: 9999 }, yeni];
    const links = { "claude:eski": { group: "app", at: 9999 } };
    expect(ids(sessionsOfGroup("app", surduruldu, projects(surduruldu, links), links))).toEqual([
      "yeni",
      "orta",
      "eski",
    ]);
  });

  it("aynı anda açılanların sırası da sabit", () => {
    const b = session("b", "/w/app", { createdAt: 5 });
    const a = session("a", "/w/app", { createdAt: 5 });
    for (const list of [[a, b], [b, a]]) {
      expect(ids(sessionsOfGroup("app", list, projects(list), {}))).toEqual(["a", "b"]);
    }
  });

  it("son çalıştırılanlarda son kullanılan üstte", () => {
    expect(ids(recentSessions([yeni, orta, eski], {}, new Map()))).toEqual(["eski", "yeni", "orta"]);
    // Sürdürülmüş ama henüz mesaj yazılmamış: başlatıldığı an sayılıyor.
    const links = { "claude:orta": { group: "app", at: 1000 } };
    expect(ids(recentSessions([yeni, orta, eski], links, new Map()))).toEqual([
      "orta",
      "eski",
      "yeni",
    ]);
  });

  it("açık oturumlar önde ve her mesajda yer değiştirmiyor", () => {
    const running = new Map([
      ["claude:yeni", 1],
      ["claude:orta", 2],
    ]);
    const once = ids(recentSessions([yeni, orta, eski], {}, running));
    expect(once).toEqual(["orta", "yeni", "eski"]);
    const yazdi = { ...yeni, updatedAt: 5000 };
    expect(ids(recentSessions([yazdi, orta, eski], {}, running))).toEqual(once);
  });

  it("gruplara dağıtılınca her grubun içinde aynı sıra", () => {
    const groups = [
      { id: "s1", name: "Bir", collapsed: false },
      { id: "s2", name: "İki", collapsed: false },
    ];
    const members = { "claude:eski": "s1", "claude:yeni": "s1", "claude:orta": "baska-grubun" };
    const out = splitByGroup([yeni, orta, eski], groups, members);
    expect(out.groups.map((g) => [g.group.id, ids(g.sessions)])).toEqual([
      ["s1", ["yeni", "eski"]],
      ["s2", []],
    ]);
    // Üyeliği bu grupta olmayan bir session grubuna: kaybolmuyor.
    expect(ids(out.ungrouped)).toEqual(["orta"]);
  });
});

describe("hangi araç, hangileri görünür", () => {
  const cl = session("a", "/w/app", { createdAt: 2 });
  const cx = session("b", "/w/app", { tool: "codex", createdAt: 1 });

  it("grupta son kullanılan araç, yoksa en yeni oturumunki", () => {
    expect(shownTool("app", emptyMeta(), [cl, cx])).toBe("claude");
    expect(shownTool("app", { ...emptyMeta(), tools: { app: "codex" } }, [cl, cx])).toBe("codex");
    expect(shownTool("app", emptyMeta(), [])).toBe(null);
  });

  it("sayılar; seçili araç oturumu yokken de duruyor", () => {
    expect(toolCounts([cl, cx, cl], "claude")).toEqual([
      { tool: "claude", count: 2 },
      { tool: "codex", count: 1 },
    ]);
    expect(toolCounts([cl], "gemini")).toEqual([
      { tool: "claude", count: 1 },
      { tool: "gemini", count: 0 },
    ]);
  });

  it("masaüstü oturumu gizli; istenirse ya da burada çalıştırıldıysa görünür", () => {
    const app = session("m", "/w/app", { origin: "app" });
    expect(isHiddenAppSession(app, emptyMeta())).toBe(true);
    expect(isHiddenAppSession(app, { ...emptyMeta(), showApp: true })).toBe(false);
    const links = { "claude:m": { group: "app", at: 1 } };
    expect(isHiddenAppSession(app, { ...emptyMeta(), links })).toBe(false);
    expect(isHiddenAppSession(cl, emptyMeta())).toBe(false);
  });
});

describe("oturumunu bildirmeyen aracın oturumu", () => {
  const T = 1_000_000;
  const run = (tabId: string, patch: Partial<AgentRun> = {}): AgentRun => ({
    tabId,
    groupId: "app",
    tool: "codex",
    since: T,
    sessionId: null,
    exact: false,
    resumes: false,
    folderKey: "/w/app",
    ...patch,
  });
  const kayit = (id: string, createdAt: number, patch: Partial<AgentSession> = {}) =>
    session(id, "/w/app", { tool: "codex", createdAt, updatedAt: createdAt, ...patch });
  const match = (runs: AgentRun[], sessions: AgentSession[]) =>
    Object.fromEntries([...matchRuns(runs, sessions)].map(([r, id]) => [r.tabId, id]));

  it("araç açıldıktan sonra aynı klasörde açılan kayıt", () => {
    expect(match([run("t1")], [kayit("yeni", T + 3000), kayit("eski", T - 60_000)])).toEqual({
      t1: "yeni",
    });
  });

  it("başka klasörün, aracın ve masaüstünün kaydı alınmıyor", () => {
    const yabanci = [
      session("a", "/w/web", { tool: "codex", createdAt: T + 1 }),
      kayit("b", T + 1, { tool: "gemini" }),
      kayit("c", T + 1, { origin: "app" }),
    ];
    expect(match([run("t1")], yabanci)).toEqual({});
    // Klasörü henüz bilinmeyen (yoklanmamış) araç da beklemede.
    expect(match([run("t1", { folderKey: null })], [kayit("d", T + 1)])).toEqual({});
  });

  it("sürdürülen eski kayıt, yazıldığı anda", () => {
    const eski = kayit("eski", T - 60_000);
    expect(match([run("t1", { resumes: true })], [eski])).toEqual({});
    expect(match([run("t1", { resumes: true })], [{ ...eski, updatedAt: T + 10 }])).toEqual({
      t1: "eski",
    });
    // `codex` (sürdürme değil): başka yerde süren eski oturum bu sekmenin değil.
    expect(match([run("t1")], [{ ...eski, updatedAt: T + 10 }])).toEqual({});
  });

  it("işe bağlı sekme aynı klasörde sonradan açılan session'a geçmiyor", () => {
    const bagli = run("t1", { tool: "claude", sessionId: "is" });
    const is = kayit("is", T + 1000, { tool: "claude", origin: "background" });
    const yeni = kayit("yeni", T + 90_000, { tool: "claude" });
    expect(match([bagli], [is, yeni])).toEqual({});
    // Karşılaştırma: iş olmayan session'da sekme yenisine geçiyor.
    expect(match([bagli], [{ ...is, origin: "terminal" }, yeni])).toEqual({ t1: "yeni" });
  });

  it("aynı klasörde iki sekme: bir kayıt iki sekmeye verilmiyor", () => {
    const ilk = run("t1", { sessionId: "a" });
    const ikinci = run("t2", { since: T + 60_000 });
    const kayitlar = [kayit("a", T + 1000), kayit("b", T + 61_000)];
    expect(match([ilk, ikinci], kayitlar)).toEqual({ t2: "b" });
    expect(match([ilk, ikinci], [kayitlar[0]])).toEqual({});
  });

  it("araç içinde açılan yeni oturuma geçiliyor, tek sekmeyse", () => {
    const acik = run("t1", { sessionId: "a" });
    const kayitlar = [kayit("a", T + 1000), kayit("b", T + 90_000)];
    expect(match([acik], kayitlar)).toEqual({ t1: "b" });
    // İki sekmeden hangisinde açıldığı belli değil: ikisi de yerinde kalıyor.
    expect(match([acik, run("t2", { sessionId: "c" })], kayitlar)).toEqual({});
    // Kimliği aracın kendisi bildirdiyse tahmin yok.
    expect(match([{ ...acik, exact: true }], kayitlar)).toEqual({});
  });
});
