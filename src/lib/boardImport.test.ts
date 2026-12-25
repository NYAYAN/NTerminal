import { describe, expect, it } from "vitest";

import type { AgentSession } from "../types";
import { addSessionGroup, allGroups, emptyMeta, groupTree, putInGroup } from "./agentMeta";
import { importBoard, type BoardImport } from "./boardImport";

/** SessionBoard'dan içe aktarma: gerçek dosyanın yapısında, uydurma içerikle. */

function session(id: string, root: string, folder = root): AgentSession {
  return {
    tool: "claude",
    id,
    title: id,
    cwd: folder,
    folderKey: folder,
    root,
    rootKey: root,
    branch: null,
    createdAt: 1,
    updatedAt: 1,
    origin: "app",
    open: null,
    activity: null,
    missing: false,
  };
}

const PORTAL = "c:/work/portal";
const SESSIONS = [
  session("s1", PORTAL),
  session("s2", PORTAL),
  session("s3", "c:/work/app", "c:/work/app/src"),
];
const owner = (s: AgentSession) => (s.rootKey === "c:/work/app" ? "g-app" : `folder:${s.rootKey}`);

const BOARD: BoardImport = {
  ids: { local_1: "s1", local_2: "s2", local_3: "s3", local_4: "silinmis" },
  state: {
    version: 1,
    workspaces: {
      "c:\\work\\portal": {
        favorite: true,
        name: "Portal",
        groups: [
          { id: "a", name: "Raporlar", collapsed: true },
          { id: "b", name: "Çetele", parent: "a" },
          { id: "bos", name: "Boş" },
        ],
      },
      "c:\\work\\app\\src": { hidden: true, groups: [{ id: "c", name: "Arayüz" }] },
      "d:\\eski": { favorite: true, groups: [{ id: "d", name: "Eski" }] },
    },
    assignments: {
      local_1: "a",
      local_2: "b",
      local_3: "c",
      local_4: "a",
      local_5: "d",
      local_6: "artik-olmayan-grup",
    },
  },
};

const run = (meta = emptyMeta(), board = BOARD) => importBoard(meta, board, SESSIONS, owner);

describe("SessionBoard'dan içe aktarma", () => {
  it("gruplar, içindekiler ve klasör ayarları geliyor", () => {
    const { meta, ...counts } = run();
    expect(meta.groups).toEqual({
      [`folder:${PORTAL}`]: [
        { id: "sb-a", name: "Raporlar", collapsed: true, folder: PORTAL },
        { id: "sb-b", name: "Çetele", collapsed: false, folder: PORTAL, parent: "sb-a" },
        { id: "sb-bos", name: "Boş", collapsed: false, folder: PORTAL },
      ],
      "g-app": [{ id: "sb-c", name: "Arayüz", collapsed: false, folder: "c:/work/app" }],
    });
    expect(meta.members).toEqual({
      "claude:s1": "sb-a",
      "claude:s2": "sb-b",
      "claude:s3": "sb-c",
    });
    // Alt klasörün "gizli"si projenin tamamını gizlemiyor.
    expect(meta.boardFolders).toEqual({ [PORTAL]: { favorite: true, name: "Portal" } });
    expect(counts).toEqual({ groups: 4, sessions: 3, folders: 1, missing: 2 });
  });

  it("ikinci kez aktarmak hiçbir şeyi değiştirmiyor", () => {
    const { meta } = run();
    const again = run(meta);
    expect(again.meta).toEqual(meta);
    expect([again.groups, again.sessions, again.folders]).toEqual([0, 0, 0]);
  });

  it("buradaki gruplar korunuyor: session yerinde, aynı adlı grup yeniden açılmıyor", () => {
    const mine = `folder:${PORTAL}`;
    let meta = addSessionGroup(emptyMeta(), mine, { id: "x", name: "Benim", collapsed: false });
    meta = addSessionGroup(meta, mine, { id: "y", name: "Raporlar", collapsed: false });
    meta = putInGroup(meta, "claude:s2", "x");
    const next = run(meta).meta;
    expect(next.members).toMatchObject({ "claude:s1": "y", "claude:s2": "x" });
    expect(next.groups[mine].map((g) => [g.name, g.parent])).toEqual([
      ["Benim", undefined],
      ["Raporlar", undefined],
      ["Çetele", "y"],
      ["Boş", undefined],
    ]);
  });

  it("üstünden önce yazılmış ya da birbirinin altında duran alt gruplar", () => {
    const groups = [
      { id: "b", name: "Taslak", parent: "a" },
      { id: "c", name: "Taslak", parent: "d" },
      { id: "a", name: "Raporlar" },
      { id: "d", name: "Arayüz" },
      { id: "x", name: "Bozuk", parent: "y" },
      { id: "y", name: "Kayıt", parent: "x" },
    ];
    const board = { ids: {}, state: { workspaces: { [PORTAL]: { groups } }, assignments: {} } };
    const { meta, ...counts } = run(emptyMeta(), board);
    expect(counts.groups).toBe(6);
    const tree = groupTree(allGroups(meta)).map(({ group, parent }) => [group.id, parent]);
    expect(tree).toEqual([
      ["sb-a", null],
      ["sb-b", "sb-a"],
      ["sb-d", null],
      ["sb-c", "sb-d"],
      ["sb-y", null],
      ["sb-x", "sb-y"],
    ]);
    expect(run(meta, board).meta).toEqual(meta);
  });

  it("bozuk alanlar atlanıyor", () => {
    for (const state of [null, [], {}, { workspaces: { [PORTAL]: { groups: [3, { id: 1 }] } } }]) {
      const { meta, ...counts } = run(emptyMeta(), { state, ids: {} });
      expect(meta).toEqual(emptyMeta());
      expect(counts).toEqual({ groups: 0, sessions: 0, folders: 0, missing: 0 });
    }
  });
});
