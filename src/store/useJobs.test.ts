// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AgentSession,
  Group,
  JobAct,
  JobDetail,
  JobsView,
  JobTask,
  JobView,
  TabState,
} from "../types";

/**
 * İşler sayfasının deposu.
 *
 * Konusu üç kayıp: yazılmakta olan işin ya da yanıtın silinmesi, geç kalan eski
 * görüntünün yenisini ezmesi, aynı session'ın ikinci bir sekmede açılması.
 */

const h = vi.hoisted(() => ({
  view: null as unknown as JobsView,
  detail: null as JobDetail | null,
  fail: null as string | null,
  calls: [] as unknown[][],
  changed: null as ((view: JobsView) => void) | null,
  stopped: 0,
}));

vi.mock("../lib/ipc", () => {
  const answer =
    (name: string) =>
    async (...args: unknown[]) => {
      h.calls.push([name, ...args]);
      if (h.fail) throw h.fail;
      return h.view;
    };
  return {
    api: new Proxy(
      {
        jobsState: async () => h.view,
        jobsAdd: answer("add"),
        jobEdit: answer("edit"),
        jobAct: answer("act"),
        jobDetail: async () => h.detail,
      } as Record<string, unknown>,
      { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
    ),
    onJobsChanged: async (handler: typeof h.changed) => {
      h.changed = handler;
      return () => void h.stopped++;
    },
    onPtyData: async () => () => {},
    onPtyExit: async () => () => {},
  };
});

const { setLanguage } = await import("../lib/i18n");
const { useStore } = await import("./useStore");
const { useAgents } = await import("./useAgents");
const jobs = await import("./useJobs");
const { useJobs } = jobs;

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";

function job(id: string, patch: Partial<JobView> = {}): JobView {
  return {
    id,
    title: id.toUpperCase(),
    cwd: "/w/web",
    groupId: "g1",
    project: "/w/web",
    projectPath: "/w/web",
    state: "queued",
    wait: null,
    ahead: null,
    busy: false,
    problem: null,
    sessionId: null,
    open: false,
    crowded: false,
    place: "new",
    targetId: null,
    askFirst: false,
    limitMin: 120,
    createdAt: 0,
    startedAt: null,
    movedAt: null,
    resetsAt: null,
    workedMs: 0,
    tokens: 0,
    ...patch,
  };
}

const view = (list: JobView[], patch: Partial<JobsView> = {}): JobsView => ({
  readOnly: false,
  trouble: null,
  at: 100_000,
  paused: false,
  reopened: null,
  jobs: list,
  ...patch,
});

const group = (id: string, tabs: [string, string][], defaultCwd: string | null = null) =>
  ({
    id,
    name: id,
    defaultCwd,
    activeTabId: tabs[0]?.[0] ?? null,
    tabs: tabs.map(([tab, cwd]) => ({ id: tab, title: tab, cwd, customTitle: null }) as TabState),
  }) as Group;

const titles = () => useJobs.getState().view?.jobs.map(({ title }) => title);
const toast = () => useStore.getState().ui.toast;
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  setLanguage("tr");
  h.view = view([]);
  h.detail = null;
  h.fail = null;
  h.calls = [];
  h.changed = null;
  h.stopped = 0;
  useJobs.setState({
    view: null,
    chosen: null,
    back: null,
    filter: null,
    unfolded: [],
    forms: {},
    answers: {},
  });
  useAgents.setState({ runs: {} });
  useStore.setState({
    ready: true,
    settings: { ...useStore.getState().settings, defaultProfileId: "p1" },
    activeGroupId: "g1",
    groups: [group("g1", [["t1", "/w/web"]]), group("g2", [["t2", "/w/api"]])],
  });
  useStore.getState().setUi({ page: null, toast: null });
});

describe("görüntü", () => {
  const show = (next: JobsView) => jobs.send(async () => next);

  it("geç kalan eski görüntü yenisini ezmiyor", async () => {
    await show(view([job("yeni")], { at: 5000 }));
    await show(view([job("eski")], { at: 4000 }));
    expect(titles()).toEqual(["YENI"]);
  });

  it("bilgisayarın saati geri alınınca sayfa donup kalmıyor", async () => {
    await show(view([job("a")], { at: 3_600_000 }));
    await show(view([job("b")], { at: 1000 }));
    expect(titles()).toEqual(["B"]);
  });

  it("işin sekmesinde `/clear`: sekme yeni session'a bağlanıyor", async () => {
    const run = { tabId: "t2", groupId: "g2", tool: "claude", sessionId: S1 };
    useAgents.setState({ runs: { t2: run as never } });
    await show(view([job("a", { state: "running", sessionId: S1 })]));
    expect(jobs.jobTab({ sessionId: S1 })).toBe("t2");
    await show(view([job("a", { state: "running", sessionId: S2 })]));
    expect(jobs.jobTab({ sessionId: S2 })).toBe("t2");
    expect(jobs.jobTab({ sessionId: S1 })).toBe(null);
  });

  it("sayfa kapalıyken biten iş sonraki açılışta seçili değil", async () => {
    await show(view([job("a", { state: "running", sessionId: S1 }), job("b")]));
    jobs.chooseJob("a");
    jobs.leaveJobs();
    const done = (at: number) => view([job("a", { state: "done", sessionId: S1 }), job("b")], { at });
    await show(done(200_000));
    expect(useJobs.getState().chosen).toBe(null);
    // Bildiriminden açılan bitmiş iş ise duruyor.
    jobs.showJob("a");
    await show(done(300_000));
    expect(useJobs.getState().chosen).toEqual({ kind: "job", id: "a" });
  });

  it("istek düşünce sebebi söyleniyor", async () => {
    h.fail = "disk dolu";
    expect(await jobs.send(() => Promise.reject(h.fail))).toBe(null);
    expect(toast()).toMatchObject({ tone: "err", text: expect.stringContaining("disk dolu") });
  });
});

describe("başlangıç", () => {
  it("dinliyor, bırakılınca bırakıyor", async () => {
    h.view = view([job("a")]);
    const stop = jobs.startJobs();
    await settle();
    expect(titles()).toEqual(["A"]);
    expect(toast()).toBe(null);
    h.changed!(view([job("b")], { at: 200_000 }));
    expect(titles()).toEqual(["B"]);
    stop();
    expect(h.stopped).toBe(1);
  });

  it("sıra duraklatılmış açılınca söyleniyor; düğmesi sayfayı açıyor", async () => {
    h.view = view([job("a")], { paused: true, reopened: [] });
    const stop = jobs.startJobs();
    await settle();
    expect(toast()?.text).toContain("sıra duraklatıldı");
    toast()!.action!.run();
    expect(useStore.getState().ui.page).toBe("jobs");
    stop();
  });
});

describe("yazılmakta olan iş", () => {
  const draft = () => useJobs.getState().forms.new;

  it("etkin sekmenin klasöründe ve grubunda başlıyor", () => {
    jobs.newJob();
    expect(draft()).toMatchObject({ cwd: "/w/web", groupId: "g1", place: "new", text: "" });
    // Sekmesi olmayan grupta grubun klasörü.
    useStore.setState({ groups: [group("g3", [], "/w/bos")], activeGroupId: "g3" });
    jobs.cancelForm();
    jobs.newJob();
    expect(draft()).toMatchObject({ cwd: "/w/bos", groupId: "g3" });
  });

  it("başka işe bakıp dönünce metin duruyor; başka projeden açılınca yeri değişiyor", () => {
    jobs.newJob();
    jobs.patchForm({ text: "Fatura ekranı", title: "Fatura" });
    jobs.chooseJob("a");
    jobs.leaveJobs();
    jobs.newJob({ cwd: "/w/api", groupId: "g2" });
    expect(draft()).toMatchObject({ text: "Fatura ekranı", title: "Fatura", cwd: "/w/api" });
  });

  it("formda seçili kalmış session öteki projenin işine geçmiyor", () => {
    jobs.newJob({ place: "session", sessionId: S1, cwd: "/w/web", groupId: "g1" });
    jobs.patchForm({ text: "Fatura" });
    jobs.newJob();
    expect(draft()).toMatchObject({ place: "session", sessionId: S1 });
    jobs.newJob({ cwd: "/w/api", groupId: "g2" });
    expect(draft()).toMatchObject({ text: "Fatura", place: "new", sessionId: null, cwd: "/w/api" });
  });

  it("dokunulmamış form sonrakinde baştan, seçeneği değişmiş olan duruyor", () => {
    jobs.newJob({ place: "session", sessionId: S1, cwd: "/w/api" });
    // Klasörü projenin köküne sayfa kendisi çeviriyor.
    jobs.patchForm({ cwd: "/w" }, false);
    jobs.newJob();
    expect(draft()).toMatchObject({ place: "new", sessionId: null, cwd: "/w/web" });
    jobs.patchForm({ model: "opus" });
    jobs.chooseJob("a");
    jobs.newJob();
    expect(draft()?.model).toBe("opus");
  });

  it("sayfa formla kapanınca formla açılıyor, bitmiş işle değil", async () => {
    await jobs.send(async () => view([job("a", { state: "done" }), job("b")]));
    jobs.newJob();
    jobs.leaveJobs();
    expect(useJobs.getState().chosen).toEqual({ kind: "form", key: "new" });
    jobs.chooseJob("b");
    jobs.leaveJobs();
    expect(useJobs.getState().chosen).toEqual({ kind: "job", id: "b" });
    jobs.chooseJob("a");
    jobs.leaveJobs();
    expect(useJobs.getState().chosen).toBe(null);
  });

  it("vazgeçince önceki seçime dönülüyor", () => {
    jobs.chooseJob("a");
    jobs.newJob();
    // Form açıkken yeniden basmak dönülecek yeri unutturmuyor.
    jobs.newJob();
    jobs.cancelForm();
    expect(useJobs.getState()).toMatchObject({ chosen: { kind: "job", id: "a" }, forms: {} });
    expect(draft()).toBe(undefined);
  });

  it("eklenince form kapanıyor, eklenenlerin ilki seçiliyor", async () => {
    await jobs.send(async () => view([job("a")]));
    jobs.newJob();
    h.view = view([job("a"), job("b"), job("c")]);
    const task = { ...draft(), text: "b" };
    await jobs.addJobs([task, { ...task, text: "c" }]);
    expect(h.calls).toEqual([["add", [task, { ...task, text: "c" }]]]);
    expect(useJobs.getState().chosen).toEqual({ kind: "job", id: "b" });
    expect(draft()).toBe(undefined);
  });

  it("eklenemezse yazılan duruyor", async () => {
    jobs.newJob();
    jobs.patchForm({ text: "Fatura" });
    h.fail = "disk dolu";
    await jobs.addJobs([draft()]);
    expect(useJobs.getState().chosen).toEqual({ kind: "form", key: "new" });
    expect(draft()?.text).toBe("Fatura");
  });
});

describe("var olan iş formda", () => {
  const task = { title: "A", text: "Eski metin", cwd: "/w/web", groupId: "g1" } as JobTask;
  const forms = () =>
    Object.fromEntries(Object.entries(useJobs.getState().forms).map(([key, { text }]) => [key, text]));

  it("düzenlemek yeni yazılan işe dokunmuyor", async () => {
    jobs.newJob();
    jobs.patchForm({ text: "Yeni iş" });
    h.detail = { task } as JobDetail;
    await jobs.reuseJob(job("a"), true);
    jobs.patchForm({ text: "Düzeltilmiş" });
    expect(forms()).toEqual({ a: "Düzeltilmiş", new: "Yeni iş" });
    h.view = view([job("a")]);
    await jobs.saveJob("a", useJobs.getState().forms.a);
    expect(useJobs.getState().chosen).toEqual({ kind: "job", id: "a" });
    expect(forms()).toEqual({ new: "Yeni iş" });
    expect(toast()).toBe(null);
  });

  it("yarım düzenleme başka işe bakıp dönünce duruyor", async () => {
    h.detail = { task } as JobDetail;
    await jobs.reuseJob(job("a"), true);
    jobs.patchForm({ text: "Düzeltilmiş" });
    jobs.chooseJob("b");
    jobs.newJob();
    await jobs.reuseJob(job("a"), true);
    expect(useJobs.getState().chosen).toEqual({ kind: "form", key: "a" });
    expect(forms().a).toBe("Düzeltilmiş");
    // Vazgeçilince bir sonraki işin kendi metniyle açılıyor.
    jobs.cancelForm();
    await jobs.reuseJob(job("a"), true);
    expect(forms().a).toBe("Eski metin");
  });

  it("form açıkken başlayan işe yazılan yeni iş olarak duruyor", async () => {
    // Yeniden denenirken de değişmiyor; durumu ise daha "Hazır değil".
    const late = [{ state: "running", sessionId: S1 }, { state: "notReady", busy: true }] as const;
    for (const patch of late) {
      h.detail = { task } as JobDetail;
      await jobs.reuseJob(job("a"), true);
      jobs.patchForm({ text: "Düzeltilmiş" });
      h.view = view([job("a", patch)]);
      await jobs.saveJob("a", useJobs.getState().forms.a);
      expect(toast()).toMatchObject({ tone: "err", text: expect.stringContaining("bu arada") });
      expect(useJobs.getState().chosen).toEqual({ kind: "form", key: "+a" });
      expect(jobs.editedJob("+a")).toBe(null);
      expect(forms()).toEqual({ "+a": "Düzeltilmiş" });
      jobs.cancelForm();
    }
  });
});

describe("yanıt", () => {
  it("gidince siliniyor, gitmezse duruyor", async () => {
    h.view = view([job("a", { state: "starting" }), job("b", { state: "question" })]);
    useJobs.setState({ answers: { a: "evet", b: "sonra" } });
    h.fail = "olmadı";
    await jobs.answerJob("a", "evet");
    expect(useJobs.getState().answers).toEqual({ a: "evet", b: "sonra" });
    h.fail = null;
    await jobs.answerJob("a", "evet");
    expect(h.calls.at(-1)).toEqual(["act", "a", "answer" satisfies JobAct, "evet"]);
    expect(useJobs.getState().answers).toEqual({ b: "sonra" });
  });

  it("soru sekmede yanıtlanınca yazılan sonraki soruya kalmıyor", async () => {
    useJobs.setState({ answers: { a: "evet", b: "yarım" } });
    const [a, b] = [job("a", { state: "running" }), job("b", { state: "question" })];
    await jobs.send(async () => view([a, b]));
    expect(useJobs.getState().answers).toEqual({ b: "yarım" });
  });
});

describe("çıkarmak", () => {
  it("seçim projedeki komşusuna geçiyor; geri alınınca yine o iş seçili", async () => {
    const [a, b, c] = [job("a"), job("b"), job("x", { project: "/w/api" })];
    await jobs.send(async () => view([a, c, b]));
    jobs.chooseJob("a");
    h.view = view([c, b]);
    await jobs.removeJob(a);
    expect(useJobs.getState().chosen).toEqual({ kind: "job", id: "b" });
    expect(toast()?.text).toBe("“A” sıradan çıkarıldı");

    h.view = view([a, c, b]);
    toast()!.action!.run();
    await settle();
    expect(h.calls.map(([, id, act]) => [id, act])).toEqual([
      ["a", "remove"],
      ["a", "restore"],
    ]);
    expect(useJobs.getState().chosen).toEqual({ kind: "job", id: "a" });
  });

  it("tam o sırada başlayan iş çıktı denmiyor", async () => {
    await jobs.send(async () => view([job("a"), job("b")]));
    jobs.chooseJob("a");
    h.view = view([job("a", { state: "starting", busy: true }), job("b")]);
    await jobs.removeJob(job("a"));
    expect(toast()).toBe(null);
    expect(useJobs.getState().chosen).toEqual({ kind: "job", id: "a" });
  });

  it("başka bir iş seçiliyken seçim değişmiyor", async () => {
    const [a, b] = [job("a"), job("b")];
    await jobs.send(async () => view([a, b]));
    jobs.chooseJob("b");
    h.view = view([b]);
    await jobs.removeJob(a);
    expect(useJobs.getState().chosen).toEqual({ kind: "job", id: "b" });
  });
});

describe("session'a iş vermek", () => {
  const session = { tool: "claude", id: S1, cwd: "/w/web/alt", root: "/w/web" } as AgentSession;

  it("form o sessionla ve klasörüyle açılıyor", () => {
    jobs.giveJob(session, "g2");
    expect(useStore.getState().ui.page).toBe("jobs");
    expect(useJobs.getState()).toMatchObject({
      chosen: { kind: "form", key: "new" },
      forms: { new: { place: "session", sessionId: S1, cwd: "/w/web/alt", groupId: "g2" } },
    });
  });

  it("klasörü silinmişse projesinin kökü", () => {
    expect(jobs.sessionFolder({ ...session, missing: true })).toBe("/w/web");
    expect(jobs.sessionFolder({ ...session, missing: true, root: null })).toBe("/w/web/alt");
  });
});

describe("sekmede açmak", () => {
  const tabs = () => useStore.getState().groups.map(({ tabs }) => tabs.length);

  it("açık olduğu sekmeye gidiyor", () => {
    useAgents.setState({
      runs: { t2: { tabId: "t2", groupId: "g2", tool: "claude", sessionId: S1 } as never },
    });
    jobs.openJobTab(job("a", { sessionId: S1 }));
    expect(useStore.getState().activeTab()?.tab.id).toBe("t2");
    expect(tabs()).toEqual([1, 1]);
  });

  it("değilse işin grubunda ve klasöründe; ikinci basış aynı sekmeye", () => {
    const work = job("a", { sessionId: S1, groupId: "g2", cwd: "/w/api" });
    jobs.openJobTab(work);
    expect(tabs()).toEqual([1, 2]);
    expect(useStore.getState().activeTab()?.tab.cwd).toBe("/w/api");
    jobs.openJobTab(work);
    expect(tabs()).toEqual([1, 2]);
  });

  it("grubu silinmişse etkin grupta; session'ı yoksa hiçbir şey", () => {
    jobs.openJobTab(job("a", { sessionId: S2, groupId: "yok" }));
    expect(tabs()).toEqual([2, 1]);
    jobs.openJobTab(job("b"));
    expect(tabs()).toEqual([2, 1]);
  });
});
