import { describe, expect, it } from "vitest";

import type { AgentSession } from "../types";
import { emptyMeta, type AgentMeta } from "./agentMeta";
import {
  buildBoard,
  dropOnBoard,
  placeOnBoard,
  placeSessionGroup,
  sectionGroups,
  type BoardDrag,
  type BoardDrop,
} from "./sessionBoard";

/**
 * "Tüm sessionlar"ın elle düzeni: ana gruplar, sıra ve sürüklenenin nereye
 * gideceği. Panelin kendisi `components/sessionBoard.test.tsx` içinde.
 */

function session(id: string, dir: string): AgentSession {
  return {
    tool: "claude",
    id,
    title: id,
    cwd: dir,
    folderKey: dir,
    root: dir,
    rootKey: dir,
    branch: null,
    createdAt: 1,
    updatedAt: 1,
    origin: "terminal",
    open: null,
    activity: null,
    missing: false,
  };
}

const SESSIONS = ["a", "b", "c", "d", "e"].map((name) => session(`s-${name}`, name));
const main = (id: string) => ({ id, name: id, collapsed: false });

/** a, b, e dışarıda; c ve d "M"nin içinde; "N" boş. */
const META: AgentMeta = {
  ...emptyMeta(),
  mainGroups: [main("N"), main("M")],
  boardFolders: { c: { main: "M" }, d: { main: "M" } },
};

/** Düzen: en üst düzey `""`, ötekiler ana grubun kimliğiyle. */
function levels(meta: AgentMeta, query = ""): Record<string, string[]> {
  const { nodes } = buildBoard(SESSIONS, meta, query);
  const out: Record<string, string[]> = { "": nodes.map((node) => node.id) };
  for (const node of nodes) if (node.main) out[node.id] = node.folders.map(({ key }) => key);
  return out;
}

const orderOf = (meta: AgentMeta) => buildBoard(SESSIONS, meta, "").order;
const put = (meta: AgentMeta, moved: string[], where: BoardDrop["where"], id: string) =>
  placeOnBoard(meta, orderOf(meta), moved, { where, id });

describe("panelin sırası", () => {
  it("elle sıralanmadıkça ada göre: önce ana gruplar, sonra klasörler", () => {
    expect(levels(META)).toEqual({ "": ["M", "N", "a", "b", "e"], M: ["c", "d"], N: [] });
    expect(orderOf(META)).toEqual(["M", "c", "d", "N", "a", "b", "e"]);
  });

  it("elle sıralanmışta yeni gelen klasör sonda", () => {
    const meta = { ...META, boardOrder: ["e", "N", "d", "a"] };
    expect(levels(meta)).toEqual({ "": ["e", "N", "a", "M", "b"], M: ["d", "c"], N: [] });
  });

  it("silinmiş bir ana grubu gösteren klasör en üst düzeyde", () => {
    const meta = { ...META, mainGroups: [main("N")] };
    expect(levels(meta)).toEqual({ "": ["N", "a", "b", "c", "d", "e"], N: [] });
  });

  it("boş ana grup duruyor; süzgecin boşalttığı çizilmiyor", () => {
    expect(levels(META, "s-c")).toEqual({ "": ["M"], M: ["c"] });
    // Ana grubun adı da aranıyor.
    expect(levels(META, "m")).toEqual({ "": ["M"], M: ["c", "d"] });
    const favorites = { ...META, board: { ...META.board, onlyFavorites: true } };
    expect(levels(favorites)).toEqual({ "": ["N"], N: [] });
  });
});

describe("yer değiştirme", () => {
  /** Ada göre dizili, elle dizili ve ana grupları başta olmayan düzenler. */
  const STATES = [
    META,
    { ...META, boardOrder: ["b", "M", "d", "c", "a", "N", "e"] },
    { ...META, boardOrder: ["e", "N"], boardFolders: { c: { main: "M" }, a: { main: "N" } } },
  ];
  const MAINS = ["M", "N"];

  it("bırakılan yer neresiyse öğe orada; ötekilerin yeri ve düzeyi değişmiyor", () => {
    let tried = 0;
    for (const meta of STATES) {
      const before = levels(meta);
      const ids = orderOf(meta);
      for (const moved of ids) {
        for (const target of ids.filter((id) => id !== moved)) {
          const inMain = !before[""].includes(target);
          const after = (where: BoardDrop["where"]) => {
            const next = put(meta, [moved], where, target);
            const rest = (all: Record<string, string[]>) =>
              Object.fromEntries(
                Object.entries(all).map(([level, list]) => [
                  level,
                  list.filter((id) => id !== moved),
                ]),
              );
            expect(rest(levels(next)), `${moved} ${where} ${target}`).toEqual(rest(before));
            tried += 1;
            return next;
          };
          for (const where of ["before", "after"] as const) {
            const next = after(where);
            // Ana grubun içine başka bir ana grup girmiyor.
            if (inMain && MAINS.includes(moved)) {
              expect(next).toBe(meta);
              continue;
            }
            const siblings = Object.values(levels(next)).find((list) => list.includes(target))!;
            const at = siblings.indexOf(target) + (where === "before" ? -1 : 1);
            expect(siblings[at], `${moved} ${where} ${target}`).toBe(moved);
          }
          if (!MAINS.includes(target)) continue;
          const next = after("into");
          if (MAINS.includes(moved)) expect(next).toBe(meta);
          else expect(levels(next)[target]).toContain(moved);
        }
      }
    }
    expect(tried).toBeGreaterThan(250);
  });

  it("içine bırakmak sıra vermiyor; elle dizilide ana grubun sonuna giriyor", () => {
    const sorted = put(META, ["a"], "into", "M");
    expect(sorted.boardOrder).toEqual([]);
    expect(levels(sorted).M).toEqual(["a", "c", "d"]);

    const manual = put({ ...META, boardOrder: ["a", "M", "d", "c"] }, ["a"], "into", "M");
    expect(levels(manual).M).toEqual(["d", "c", "a"]);
  });

  it("birkaç klasör paneldeki sırasıyla birlikte; içindekiler yerinden oynamıyor", () => {
    expect(levels(put(META, ["e", "a", "c"], "after", "d")).M).toEqual(["d", "c", "a", "e"]);
    // c zaten içeride: içine bırakmak onu sona atmıyor.
    expect(levels(put(META, ["e", "c"], "into", "M")).M).toEqual(["c", "d", "e"]);
  });

  it("süzgecin gizlediği klasör taşınanın yanında kalıyor", () => {
    const meta = { ...META, boardFolders: { ...META.boardFolders, b: { hidden: true } } };
    expect(levels(meta)[""]).toEqual(["M", "N", "a", "e"]);
    const next = put(meta, ["e"], "before", "a");
    expect(next.boardOrder.slice(-3)).toEqual(["e", "a", "b"]);
  });

  it("bir şey değişmeyecekse aynı belge: çizgi çıkmıyor, dosyaya yazılmıyor", () => {
    for (const meta of STATES.slice(0, 2)) {
      expect(put(meta, ["a"], "before", "a")).toBe(meta);
      expect(put(meta, ["c"], "into", "M")).toBe(meta);
      expect(put(meta, ["M"], "before", "d")).toBe(meta);
    }
    expect(put(META, ["b"], "after", "a")).toBe(META);
    expect(put(META, ["b"], "before", "e")).toBe(META);
    expect(put(META, ["N"], "after", "M")).toBe(META);
  });
});

describe("session grubu ve session", () => {
  const group = (id: string, folder: string) => ({ id, name: id, collapsed: false, folder });
  const meta: AgentMeta = {
    ...emptyMeta(),
    groups: {
      "folder:a": [group("a1", "a"), group("a2", "a"), group("a3", "a")],
      "folder:b": [group("b1", "b"), group("b2", "b")],
    },
    groupOrder: ["b2", "b1"],
  };
  const groupsOf = (m: AgentMeta, key: string) =>
    buildBoard(SESSIONS, m, "")
      .folders.find((folder) => folder.key === key)!
      .groups.map((item) => item.group.id);
  const drop = (drag: BoardDrag, where: BoardDrop["where"], id: string, m = meta) =>
    dropOnBoard(m, buildBoard(SESSIONS, m, ""), drag, { where, id });

  it("grup klasörünün içinde sıralanıyor, öteki klasörünkiler olduğu gibi", () => {
    const drag: BoardDrag = { kind: "group", ids: ["a3"], folder: "a" };
    const next = drop(drag, "before", "a1");
    expect(groupsOf(next, "a")).toEqual(["a3", "a1", "a2"]);
    expect(groupsOf(next, "b")).toEqual(["b2", "b1"]);
    expect(groupsOf(drop(drag, "after", "a1"), "a")).toEqual(["a1", "a3", "a2"]);
    expect(drop(drag, "after", "a2")).toBe(meta);
    expect(placeSessionGroup(meta, ["a1", "a2", "a3"], "a1", { where: "after", id: "a1" })).toBe(
      meta,
    );
  });

  it("alt gruplarıyla tek parça: altına, yanına, en üst düzeye", () => {
    const tree = (m: AgentMeta) =>
      buildBoard(SESSIONS, m, "")
        .folders.find(({ key }) => key === "a")!
        .groups.map(({ group: { id }, parent }) => (parent ? `${parent}>${id}` : id));
    const move = (m: AgentMeta, id: string, where: BoardDrop["where"], at: string) =>
      drop({ kind: "group", ids: [id], folder: "a" }, where, at, m);
    const nested = move(move(meta, "a2", "into", "a1"), "a3", "into", "a2");
    expect(tree(nested)).toEqual(["a1", "a1>a2", "a2>a3"]);
    // Kendi altına ya da torununun yanına: aynı belge.
    for (const where of ["into", "before", "after"] as const) {
      expect(move(nested, "a1", where, "a3")).toBe(nested);
    }
    expect(move(nested, "a2", "into", "a1")).toBe(nested);

    const out = move(nested, "a2", "after", "a1");
    expect(tree(out)).toEqual(["a1", "a2", "a2>a3"]);
    // Zaten ardında: alt gruplar araya girse de sıra değişmiyor.
    expect(move(out, "a2", "after", "a1")).toBe(out);
    expect(tree(move(out, "a1", "after", "a2"))).toEqual(["a2", "a2>a3", "a1"]);
    // Klasörün başlığı üst gruptan çıkarıyor.
    expect(tree(move(nested, "a3", "into", "a"))).toEqual(["a1", "a1>a2", "a3"]);
    expect(move(nested, "a1", "into", "a")).toBe(nested);
  });

  it("boş üst grup dolu alt grubuyla duruyor, klasörsüz boş alt grup üstüyle", () => {
    const at = (id: string, parent?: string) => ({ id, name: id, collapsed: false, parent });
    const m: AgentMeta = {
      ...emptyMeta(),
      groups: { g: [at("ust"), at("dolu", "ust"), at("bos", "ust"), at("ilgisiz")] },
      members: { "claude:s-a": "dolu" },
    };
    const view = buildBoard(SESSIONS, m, "").folders.map(({ key, groups }) => [
      key,
      groups.map((item) => [item.group.id, item.sessions.length, item.all.length]),
    ]);
    expect(view[0]).toEqual(["a", [["ust", 0, 1], ["dolu", 1, 1], ["bos", 0, 0]]]);
    expect(view[1]).toEqual(["b", []]);
    // Aramada boş olan yok, eşleşenin üstü var.
    expect(buildBoard(SESSIONS, m, "s-a").folders[0].groups.map((g) => g.group.id)).toEqual([
      "ust",
      "dolu",
    ]);
  });

  it("session gruba giriyor; grup olmayan her yer gruptan çıkarıyor", () => {
    const drag: BoardDrag = { kind: "session", ids: ["claude:s-a"], folder: "a" };
    const inside = drop(drag, "into", "a2");
    expect(inside.members).toEqual({ "claude:s-a": "a2" });
    for (const id of ["a/loose", "a"]) expect(drop(drag, "into", id, inside).members).toEqual({});
    expect(drop(drag, "into", "a2", inside)).toBe(inside);
    expect(drop(drag, "into", "a")).toBe(meta);
  });
});

describe("sekmelerin altındaki bölümün session grupları", () => {
  const group = (id: string, folder?: string) => ({ id, name: id, collapsed: false, folder });
  /** Klasör → sahibi olan N-Terminal grubu; `projects` bunu söylüyor. */
  const project = (id: string, dir: string) => ({
    id,
    folders: [{ folderKey: dir, rootKey: dir, weight: 1 }],
    chosen: null,
  });
  const groups = {
    g1: [group("kendi")],
    g2: [group("dolu", "a"), group("bos", "a")],
    "folder:a": [group("klasorun", "a")],
    silinmis: [group("sahipsiz", "a"), group("baska", "b")],
  };
  const meta: AgentMeta = { ...emptyMeta(), groups, members: { "claude:s-a": "dolu" } };
  const show = (projects: Parameters<typeof sectionGroups>[3]) =>
    sectionGroups("g1", [SESSIONS[0]], SESSIONS, projects, meta).map(({ id }) => id);

  it("proje başka gruptan geçtiyse grupları da geliyor", () => {
    expect(show([project("g1", "a"), project("g2", "b")])).toEqual([
      "kendi",
      "dolu",
      "bos",
      "klasorun",
      "sahipsiz",
    ]);
  });

  it("öteki grup hâlâ aynı projedeyse boş grubu onda kalıyor", () => {
    expect(show([project("g1", "a"), project("g2", "a")])).not.toContain("bos");
  });
});
