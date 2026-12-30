import { describe, expect, it } from "vitest";

import {
  addMainGroup,
  addSessionGroup,
  addSubgroup,
  BOARD_WIDTH,
  emptyMeta,
  forgetSessions,
  groupTree,
  setBoard,
  setBoardFolders,
  linkSession,
  nestGroup,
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
  type AgentMeta,
} from "./agentMeta";

const KEY = "claude:a";
const grup = (id: string) => ({ id, name: id, collapsed: false });

describe("güncellemeden sonra geri açılacaklar", () => {
  it("okunuyor; bozuk kayıt komuta dönüşmüyor", () => {
    const iyi = { command: "claude --resume a", key: KEY };
    const raw = { reopen: { t1: iyi, t2: { command: "claude" }, t3: { command: "" }, t4: "claude", t5: { key: KEY } } };
    expect(sanitizeMeta(raw).reopen).toEqual({ t1: iyi, t2: { command: "claude", key: null } });
    expect(sanitizeMeta({ reopen: "claude" }).reopen).toEqual({});
  });
});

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

describe("alt gruplar", () => {
  const g = (id: string, parent?: string) => ({ id, name: id, collapsed: false, parent });
  const tree = (groups: ReturnType<typeof g>[]) =>
    groupTree(groups).map(({ group, parent }) => (parent ? `${parent}>${group.id}` : group.id));
  const base: AgentMeta = {
    ...emptyMeta(),
    groups: { app: [g("a"), g("b", "a"), g("c", "b")], web: [g("w")] },
    members: { "claude:1": "a", "claude:2": "b", "claude:3": "c" },
  };

  it("üstü bulunamayan ya da birbirinin altında duran grup kaybolmuyor", () => {
    expect(tree([g("c", "a"), g("a"), g("b")])).toEqual(["a", "a>c", "b"]);
    expect(tree([g("a", "yok"), g("b", "a")])).toEqual(["a", "a>b"]);
    expect(tree([g("a", "b"), g("b", "a"), g("c", "c"), g("d")])).toEqual(["d", "a", "a>b", "c"]);
  });

  it("kendi altına ya da torununun altına taşınamıyor", () => {
    for (const parent of ["a", "b", "c", "yok"]) expect(nestGroup(base, "a", parent)).toBe(base);
    expect(nestGroup(base, "b", "a")).toBe(base);
    expect(nestGroup(base, "a", null)).toBe(base);
  });

  it("alt gruplarıyla, yeni üstünün listesine taşınıyor; üyelikler aynı", () => {
    const next = nestGroup(base, "b", "w");
    expect(next.groups.app.map(({ id }) => id)).toEqual(["a"]);
    expect(tree(next.groups.web as never)).toEqual(["w", "w>b", "b>c"]);
    expect(next.members).toBe(base.members);
  });

  it("silinince içindekiler bir üst düzeye geçiyor, hiçbir session kaybolmuyor", () => {
    const next = removeSessionGroup(base, "b");
    expect(tree(next.groups.app as never)).toEqual(["a", "a>c"]);
    expect(next.members).toEqual({ "claude:1": "a", "claude:2": "a", "claude:3": "c" });
    const top = removeSessionGroup(next, "a");
    expect(tree(top.groups.app as never)).toEqual(["c"]);
    expect(top.members).toEqual({ "claude:3": "c" });
  });

  it("yeni alt grup üstünün listesinde ve klasöründe; kapalı üst açılıyor", () => {
    const meta = {
      ...base,
      groups: { app: [{ id: "a", name: "a", collapsed: true, folder: "/w" }] },
    };
    expect(addSubgroup(meta, "a", { id: "n", name: "Yeni" }).groups).toEqual({
      app: [
        { id: "a", name: "a", collapsed: false, folder: "/w" },
        { id: "n", name: "Yeni", collapsed: false, folder: "/w", parent: "a" },
      ],
    });
    expect(addSubgroup(meta, "yok", { id: "n", name: "Yeni" })).toBe(meta);
  });

  it("dosyaya yazılıp okunuyor; üst grubu olmayan eski kayıt olduğu gibi", () => {
    const old = { groups: { app: [{ id: "a", name: "a", collapsed: false }] } };
    expect(sanitizeMeta(old).groups).toEqual(old.groups);
    expect("parent" in sanitizeMeta(old).groups.app[0]).toBe(false);
    const read = sanitizeMeta(JSON.parse(JSON.stringify(base)));
    expect(tree(read.groups.app as never)).toEqual(["a", "a>b", "b>c"]);
    expect(sanitizeMeta({ groups: { app: [{ ...g("a"), parent: 5 }] } }).groups.app[0].parent).toBe(
      undefined,
    );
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

  /** İSTEK: "en üst grubu kapattığımızda alt gruplar açık kalıyor". */
  it("adının başına boşluk konmuş gruplar gerçek alt gruba dönüyor", () => {
    const g = (id: string, name: string, rest = {}) => ({ id, name, collapsed: false, ...rest });
    const read = (list: object[], groupOrder: string[] = []) =>
      sanitizeMeta({ groups: { app: list }, groupOrder }).groups.app.map((group) => [
        group.id,
        group.name,
        group.parent ?? null,
      ]);
    const list = [
      g("j", "JIRA"),
      g("a", "   ŞA"),
      g("b", "\u00a0\u00a0\u00a0OKUL"),
      g("c", "      NPRTL"),
      g("d", "Diğer"),
      g("e", " Kendi", { parent: "a" }),
    ];
    const nested = [
      ["j", "JIRA", null],
      ["a", "ŞA", "j"],
      ["b", "OKUL", "j"],
      ["c", "NPRTL", "b"],
      ["d", "Diğer", null],
      ["e", "Kendi", "a"],
    ];
    expect(read(list)).toEqual(nested);
    // Okunan belge yeniden okununca aynı.
    const once = sanitizeMeta({ groups: { app: list } });
    expect(sanitizeMeta(once)).toEqual(once);
    // Üst, ekrandaki sıraya göre; başka klasörün grubu ve olmayan üst sayılmıyor.
    expect(read([g("a", " A"), g("x", "X"), g("y", "Y")], ["y", "a", "x"])[0]).toEqual(["a", "A", "y"]);
    expect(read([g("x", "X", { folder: "C:/1" }), g("a", " A", { folder: "C:/2" })])[1][2]).toBe(null);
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
