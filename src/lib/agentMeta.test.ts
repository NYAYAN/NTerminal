import { describe, expect, it } from "vitest";

import {
  addMainGroup,
  addSessionGroup,
  BOARD_WIDTH,
  emptyMeta,
  forgetSessions,
  setBoard,
  setBoardFolders,
  linkSession,
  putInGroup,
  removeMainGroup,
  removeSessionGroup,
  renameSession,
  sanitizeMeta,
  setFolder,
  setTool,
  togglePart,
  updateMainGroup,
  updateSessionGroup,
} from "./agentMeta";

const KEY = "claude:a";
const grup = (id: string) => ({ id, name: id, collapsed: false });

describe("session adı", () => {
  it("veriliyor, kırpılıyor, boşaltılınca aracın adına dönülüyor", () => {
    const adli = renameSession(emptyMeta(), KEY, "  Giriş hatası ");
    expect(adli.names).toEqual({ [KEY]: "Giriş hatası" });
    expect(renameSession(adli, KEY, "  ").names).toEqual({});
  });

  it("değişiklik yoksa aynı belge: boşuna yazma ve çizim yok", () => {
    const bos = emptyMeta();
    expect(renameSession(bos, KEY, "")).toBe(bos);
    const adli = renameSession(bos, KEY, "x");
    expect(renameSession(adli, KEY, "x")).toBe(adli);
    expect(putInGroup(bos, KEY, null)).toBe(bos);
    const secili = setTool(bos, "g1", "codex");
    expect(setTool(secili, "g1", "codex")).toBe(secili);
  });
});

describe("session grupları", () => {
  it("oturum tek grupta; başka gruba konunca taşınıyor", () => {
    let meta = addSessionGroup(emptyMeta(), "g1", grup("s1"));
    meta = addSessionGroup(meta, "g1", grup("s2"));
    meta = putInGroup(putInGroup(meta, KEY, "s1"), KEY, "s2");
    expect(meta.groups.g1.map((g) => g.id)).toEqual(["s1", "s2"]);
    expect(meta.members).toEqual({ [KEY]: "s2" });
  });

  it("silinen grup yalnızca kendi üyelerini bırakıyor", () => {
    let meta = addSessionGroup(emptyMeta(), "g1", grup("s1"));
    meta = addSessionGroup(meta, "g2", grup("s2"));
    meta = putInGroup(putInGroup(meta, KEY, "s1"), "claude:b", "s2");
    meta = renameSession(meta, KEY, "ad");
    const sonra = removeSessionGroup(meta, "s1");
    expect(sonra.groups).toEqual({ g1: [], g2: [grup("s2")] });
    expect(sonra.members).toEqual({ "claude:b": "s2" });
    // Oturumun adı grubun değil, kalıyor.
    expect(sonra.names).toEqual({ [KEY]: "ad" });
  });

  it("ad ve katlama yalnızca o grupta değişiyor", () => {
    let meta = addSessionGroup(emptyMeta(), "g1", grup("s1"));
    meta = addSessionGroup(meta, "g1", grup("s2"));
    meta = updateSessionGroup(meta, "s2", { name: "Ödeme", collapsed: true });
    expect(meta.groups.g1).toEqual([grup("s1"), { id: "s2", name: "Ödeme", collapsed: true }]);
  });
});

describe("çalıştırıldığı grup", () => {
  it("son çalıştırılan yer geçerli, zaman geri gitmiyor", () => {
    let meta = linkSession(emptyMeta(), KEY, "g1", 200);
    expect(linkSession(meta, KEY, "g1", 100)).toBe(meta);
    meta = linkSession(meta, KEY, "g2", 150);
    expect(meta.links[KEY]).toEqual({ group: "g2", at: 200 });
  });

  it("bağlar birikmiyor: en eskiler düşüyor", () => {
    let meta = emptyMeta();
    meta.links = Object.fromEntries(
      Array.from({ length: 5000 }, (_, i) => [`claude:${i}`, { group: "g1", at: i + 1 }]),
    );
    meta = linkSession(meta, KEY, "g1", 9999);
    expect(Object.keys(meta.links)).toHaveLength(5000);
    expect(meta.links["claude:0"]).toBeUndefined();
    expect(meta.links["claude:1"]).toBeDefined();
    expect(meta.links[KEY]).toBeDefined();
  });
});

it("silinen oturumdan geriye bir şey kalmıyor, ötekiler olduğu gibi", () => {
  const other = "codex:x";
  let meta = addSessionGroup(emptyMeta(), "g1", grup("s1"));
  for (const key of [KEY, other]) {
    meta = linkSession(putInGroup(renameSession(meta, key, "ad"), key, "s1"), key, "g1", 5);
  }
  const left = forgetSessions(meta, [KEY]);
  for (const map of [left.names, left.links, left.members]) expect(Object.keys(map)).toEqual([other]);
  expect(left.groups).toEqual(meta.groups);
});

describe("ana klasör", () => {
  it("grup başına bir tane; kaldırılınca yalnızca o grubunki gidiyor", () => {
    let meta = setFolder(setFolder(emptyMeta(), "g1", "/w"), "g2", "/x");
    expect(setFolder(meta, "g1", "/w")).toBe(meta);
    meta = setFolder(meta, "g1", null);
    expect(meta.folders).toEqual({ g2: "/x" });
    expect(setFolder(meta, "g1", null)).toBe(meta);
  });
});

describe("tüm sessionlar paneli", () => {
  it("varsayılana dönen klasör belgeden siliniyor", () => {
    let meta = setBoardFolders(emptyMeta(), ["/a", "/b"], { open: true });
    meta = setBoardFolders(meta, ["/a"], { name: " Portal " });
    expect(meta.boardFolders).toEqual({ "/a": { open: true, name: "Portal" }, "/b": { open: true } });
    meta = setBoardFolders(meta, ["/a", "/b"], { open: false, name: "" });
    expect(meta.boardFolders).toEqual({});
  });

  it("ana grup klasörleri içine alıyor; silinince onlar en üst düzeye dönüyor", () => {
    let meta = addMainGroup(emptyMeta(), grup("m1"), ["/a", "/b"]);
    meta = addMainGroup(updateMainGroup(meta, "m1", { name: "Scratch" }), grup("m2"), ["/c"]);
    expect(meta.mainGroups.map((main) => main.name)).toEqual(["Scratch", "m2"]);
    // Elle sıra yokken yeni grup sıra başlatmıyor; varken en üste geliyor.
    expect(meta.boardOrder).toEqual([]);
    meta = addMainGroup({ ...meta, boardOrder: ["m1", "/a"] }, grup("m3"), []);
    expect(meta.boardOrder).toEqual(["m3", "m1", "/a"]);

    meta = removeMainGroup(setBoardFolders(meta, ["/a"], { favorite: true }), "m1");
    expect(meta.mainGroups.map((main) => main.id)).toEqual(["m2", "m3"]);
    expect(meta.boardOrder).toEqual(["m3", "/a"]);
    expect(meta.boardFolders).toEqual({ "/a": { favorite: true }, "/c": { main: "m2" } });
  });

  it("silinen session grubu sıradan da çıkıyor", () => {
    const meta = addSessionGroup({ ...emptyMeta(), groupOrder: ["s2", "s1"] }, "g1", grup("s1"));
    expect(removeSessionGroup(meta, "s1").groupOrder).toEqual(["s2"]);
  });

  it("kaydedilip geri okunuyor; bozuk alan varsayılana dönüyor", () => {
    let meta = setBoard(emptyMeta(), { width: 300, grouped: true, hideApp: true });
    meta = addSessionGroup(meta, "folder:/a", { ...grup("s1"), folder: "/a" });
    meta = setBoardFolders(meta, ["/a"], { favorite: true });
    meta = addMainGroup({ ...meta, boardOrder: ["/a"], groupOrder: ["s1"] }, grup("m1"), ["/a"]);
    expect(sanitizeMeta(JSON.parse(JSON.stringify(meta)))).toEqual(meta);

    const bozuk = sanitizeMeta({
      board: { width: 9000 },
      boardFolders: { "/a": { open: 1, main: 4 }, "/b": 3 },
      mainGroups: [{ id: "m1", name: "Bir", collapsed: "evet" }, { id: 2, name: "x" }, null],
      boardOrder: ["m1", 5, null],
      groupOrder: "s1",
    });
    expect(bozuk.board).toEqual({ ...emptyMeta().board, width: BOARD_WIDTH.max });
    expect(bozuk.boardFolders).toEqual({});
    expect(bozuk.mainGroups).toEqual([{ id: "m1", name: "Bir", collapsed: false }]);
    expect(bozuk.boardOrder).toEqual(["m1"]);
    expect(bozuk.groupOrder).toEqual([]);
  });
});

describe("diskten okunan belge", () => {
  it("yazılan aynen okunuyor", () => {
    let meta = addSessionGroup(emptyMeta(), "g1", grup("s1"));
    meta = putInGroup(renameSession(meta, KEY, "ad"), KEY, "s1");
    meta = setTool(linkSession(meta, KEY, "g1", 5), "g1", "gemini");
    meta = { ...setFolder(meta, "g1", "/w"), open: true, height: 260, showApp: true };
    meta = togglePart(togglePart(meta, "recentClosed", "g1"), "looseClosed", "g2");
    meta = { ...meta, showRecent: false };
    expect(sanitizeMeta(JSON.parse(JSON.stringify(meta)))).toEqual(meta);
  });

  it("renk yalnızca `#rrggbb`: stile yazılıyor", () => {
    const renk = "#58a6ff";
    let meta = addSessionGroup(emptyMeta(), "g1", { ...grup("s1"), color: renk });
    meta = addMainGroup(meta, { ...grup("m1"), color: renk }, []);
    meta = setBoardFolders(meta, ["/a"], { color: renk });
    expect(sanitizeMeta(JSON.parse(JSON.stringify(meta)))).toEqual(meta);

    for (const color of ["red", "#fff", "url(x)", 5, null]) {
      const bozuk = sanitizeMeta({
        groups: { g1: [{ ...grup("s1"), color }] },
        mainGroups: [{ ...grup("m1"), color }],
        boardFolders: { "/a": { color } },
      });
      expect(bozuk.groups.g1).toEqual([grup("s1")]);
      expect(bozuk.mainGroups).toEqual([grup("m1")]);
      expect(bozuk.boardFolders).toEqual({});
    }
  });

  it("bölüm kapalı başlıyor; 0.4.18'in kendiliğinden yazdığı 'açık' seçim sayılmıyor", () => {
    // İSTEK: "Sessionlar kapalı gelsin, kişi isterse açsın." O sürümde bölüm
    // açık başlıyordu ve dosyaya `collapsed: false`u kişi değil uygulama yazdı.
    expect(emptyMeta().open).toBe(false);
    expect(sanitizeMeta({ collapsed: false }).open).toBe(false);
    expect(sanitizeMeta({ open: true }).open).toBe(true);
  });

  it("anlamsız yükseklik seçilmemiş sayılıyor", () => {
    for (const height of [0, -40, null]) expect(sanitizeMeta({ height }).height).toBe(null);
  });

  it("dosya yok ya da bozuk alanlar: kalanı kurtarılıyor", () => {
    for (const raw of [null, undefined, [], "x", 3]) expect(sanitizeMeta(raw)).toEqual(emptyMeta());
    expect(
      sanitizeMeta({
        names: { a: "ad", b: 3, c: "  " },
        links: { a: { group: "g1" }, b: "g1", c: { group: 4, at: 1 } },
        groups: { g1: [{ id: "s1", name: "Bir" }, { id: 2 }, null], g2: "x" },
        members: { a: "s1", b: null },
        tools: { g1: "codex", g2: "bilinmeyen", g3: "toString" },
        folders: { g1: "/w", g2: 3, g3: " " },
        open: "evet",
        height: "260",
      }),
    ).toEqual({
      ...emptyMeta(),
      names: { a: "ad" },
      links: { a: { group: "g1", at: 0 } },
      groups: { g1: [{ id: "s1", name: "Bir", collapsed: false }] },
      members: { a: "s1" },
      tools: { g1: "codex" },
      folders: { g1: "/w" },
    });
  });
});
