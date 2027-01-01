// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  Group,
  JobDetail,
  JobSetup,
  JobSpot,
  JobState,
  JobsView,
  JobTask,
  JobView,
  TabState,
} from "../types";

/**
 * "İşler" sayfası.
 *
 * İSTEK: "sessionları yönetecek bir orkestrasyon yapısı"; "ne olacağını
 * görmeden onaylamak istemiyorum". Sıra Rust'ta yürüyor; burada sınanan,
 * kullanıcının neyi gördüğü ve düğmelerin doğru isteği gönderdiği.
 */

const h = vi.hoisted(() => ({
  view: null as unknown as JobsView,
  details: {} as Record<string, Partial<JobDetail>>,
  setup: null as JobSetup | null,
  spot: {} as Partial<JobSpot>,
  calls: [] as unknown[][],
  reads: 0,
}));

vi.mock("../lib/ipc", () => {
  const answer =
    (name: string) =>
    async (...args: unknown[]) => {
      h.calls.push([name, ...args]);
      return h.view;
    };
  return {
    api: new Proxy(
      {
        jobsState: async () => {
          h.reads += 1;
          return h.view;
        },
        jobsAdd: answer("add"),
        jobEdit: answer("edit"),
        jobAct: answer("act"),
        jobMove: answer("move"),
        jobsPause: answer("pause"),
        jobDetail: async (id: string) => ({
          task: task({ text: `${id} metni` }),
          said: "",
          result: null,
          questions: [],
          plan: null,
          tool: null,
          send: null,
          ...h.details[id],
        }),
        jobsSpot: async (cwd: string) => ({
          project: cwd,
          projectPath: cwd,
          folder: cwd,
          free: true,
          ...h.spot,
        }),
        jobsSetup: async () => h.setup,
        agentSessions: async () => null,
        agentMessages: async () => [{ author: "agent", text: "Bütün sohbet", at: 1 }],
      } as Record<string, unknown>,
      { get: (target, prop) => target[prop as string] ?? (async () => undefined) },
    ),
    onPtyData: async () => () => {},
    onPtyExit: async () => () => {},
  };
});

const { setLanguage } = await import("../lib/i18n");
const { blankTask } = await import("../lib/jobs");
const { setPlatform } = await import("../lib/platform");
const { useStore } = await import("../store/useStore");
const { useAgents } = await import("../store/useAgents");
const { newJob, useJobs } = await import("../store/useJobs");
const { dataTransfer, dragOverAt, withRect } = await import("../test/drag");
const { ContextMenu } = await import("./ContextMenu");
const { GroupRail } = await import("./GroupRail");
const { GroupSidebar } = await import("./GroupSidebar");
const { JobsPage } = await import("./JobsPage");

const S1 = "11111111-1111-4111-8111-111111111111";

function task(patch: Partial<JobTask> = {}): JobTask {
  return { ...blankTask(useStore.getState().settings.behavior), cwd: "/w/web", ...patch };
}

function job(id: string, patch: Partial<JobView> = {}): JobView {
  return {
    id,
    title: id,
    cwd: "/w/web",
    groupId: "Portal",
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

/** Claude'a verilmiş iş. */
const given = (id: string, state: JobState, patch: Partial<JobView> = {}) =>
  job(id, { state, sessionId: `s-${id}`, startedAt: 1, workedMs: 14 * 60_000, ...patch });

const view = (jobs: JobView[], patch: Partial<JobsView> = {}): JobsView => ({
  readOnly: false,
  trouble: null,
  at: Date.now(),
  paused: false,
  reopened: null,
  jobs,
  ...patch,
});

function group(id: string, cwd: string): Group {
  const tab = {
    id: `${id}-1`,
    title: id,
    customTitle: null,
    profileId: "p1",
    cwd,
    lastCommand: null,
  } as TabState;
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
    activeTabId: tab.id,
    tabs: [tab],
  };
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve))));

/** Sayfa, ilk okuması bitmiş olarak. */
async function page(jobs: JobView[], patch: Partial<JobsView> = {}) {
  h.view = view(jobs, patch);
  useStore.getState().setUi({ page: "jobs" });
  render(<JobsPage />);
  await settle();
}

const rows = () => [...document.querySelectorAll<HTMLElement>(".jobs-row")];
const texts = () => rows().map((el) => [...el.children].map((child) => child.textContent));
const row = (name: string) => rows().find((el) => el.querySelector(".jobs-name")?.textContent === name)!;
const states = () => rows().map((el) => el.querySelector(".jobs-state")?.textContent);
const detail = () => screen.queryByRole("complementary", { name: "Ayrıntı" });
const shown = () => detail()?.querySelector("h2")?.textContent;
const buttons = () =>
  [...detail()!.querySelectorAll(".ports-buttons button")].map((el) => el.textContent);
const button = (name: string | RegExp) => within(detail()!).getByRole("button", { name });
const click = async (el: Element) => {
  fireEvent.click(el);
  await settle();
};
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const acts = () => h.calls.filter(([name]) => name === "act").map(([, ...rest]) => rest);

const narrow = () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
};

const { settings } = useStore.getState();

beforeEach(() => {
  setLanguage("tr");
  h.details = {};
  h.setup = null;
  h.spot = {};
  h.calls = [];
  h.reads = 0;
  useJobs.setState({
    view: null,
    chosen: null,
    back: null,
    filter: null,
    unfolded: [],
    forms: {},
    answers: {},
  });
  useAgents.setState({ runs: {}, scan: null });
  useStore.setState({
    ready: true,
    settings: { ...settings, defaultProfileId: "p1" },
    activeGroupId: "Portal",
    groups: [group("Portal", "/w/web"), group("Survey", "/w/anket")],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useStore.setState({ groups: [], activeGroupId: null });
  useStore.getState().setUi({ page: null, toast: null });
});

describe("liste", () => {
  it("proje proje; numara, ad, neyi beklediği ve süresi", async () => {
    await page([
      given("Fatura", "running"),
      job("Testler", { wait: "turn", ahead: "Fatura" }),
      given("Anket", "done", { project: "/w/anket", groupId: "Survey" }),
    ]);
    expect(texts()).toEqual([
      ["1", "Fatura", "Çalışıyor", "14 dk"],
      ["2", "Testler", "1 bitince", ""],
      ["1", "Anket", "Bitti", "14 dk"],
    ]);
    const heads = [...document.querySelectorAll(".jobs-head")].map((el) => el.textContent);
    expect(heads).toEqual([
      expect.stringMatching(/^Portal.*0\/2 bitti$/),
      expect.stringMatching(/^Survey.*1\/1 bitti$/),
    ]);
  });

  it("Sıkı'da hata veren iş sizi bekleyenlerden ayrı renkte ve çarpıyla", async () => {
    const look = async (design: "compact" | "kokpit") => {
      useStore.setState({
        settings: { ...settings, appearance: { ...settings.appearance, design } },
      });
      await page([given("a", "question"), given("b", "failed")]);
      const found = rows().map((el) => {
        const state = el.querySelector(".jobs-state")!;
        return [state.className.replace("jobs-state ", ""), state.querySelector("svg")?.outerHTML];
      });
      cleanup();
      return found;
    };
    const [[asking, askMark], [failed, failMark]] = await look("kokpit");
    expect([failed, failMark]).toEqual([asking, askMark]);
    const compact = await look("compact");
    expect(compact[0]).toEqual([asking, askMark]);
    expect(compact[1][0]).toBe("err");
    expect(compact[1][1]).not.toBe(askMark);
  });

  it("eski bitenler tek satırda katlı; basınca açılıyor", async () => {
    await page([
      given("a", "done"),
      given("b", "done"),
      given("c", "done"),
      given("d", "running"),
    ]);
    const names = () => rows().map((el) => el.querySelector(".jobs-name")!.textContent);
    expect(names()).toEqual(["2 iş daha bitti", "c", "d"]);
    fireEvent.click(rows()[0]);
    expect(names()).toEqual(["2 iş daha bitti", "a", "b", "c", "d"]);
    // Açılan satırların numarası projedeki yeri.
    expect(rows()[1].querySelector(".jobs-n")!.textContent).toBe("1");
  });

  it("katlananların atlananı bitmiş sayılmıyor", async () => {
    await page([
      given("a", "done"),
      given("b", "skipped"),
      given("c", "done"),
      given("x", "skipped", { project: "/w/anket" }),
      given("y", "skipped", { project: "/w/anket" }),
      given("z", "done", { project: "/w/anket" }),
    ]);
    const names = rows().map((el) => el.querySelector(".jobs-name")!.textContent);
    expect(names).toEqual(["1 iş daha bitti, 1 iş atlandı", "c", "2 iş atlandı", "z"]);
  });

  it("açılışta beni bekleyen iş seçili", async () => {
    await page([given("a", "running"), given("b", "question", { project: "/w/anket" })]);
    expect(shown()).toBe("b");
  });

  it("süzgeç sayılarıyla; boş kalınca söylüyor", async () => {
    await page([given("a", "running"), given("b", "failed"), job("c", { wait: "slot" })]);
    const seg = screen.getByRole("group", { name: "Süzgeç" });
    expect([...seg.children].map((el) => el.textContent)).toEqual([
      "Hepsi3",
      "Sizi bekliyor1",
      "Çalışıyor1",
    ]);
    fireEvent.click(within(seg).getByText("Sizi bekliyor"));
    expect(states()).toEqual(["Hata verdi"]);
    act(() => useJobs.setState({ view: view([given("a", "running")], { at: Date.now() + 1 }) }));
    expect(rows()).toEqual([]);
    expect(screen.getByText("Sizi bekleyen iş yok.")).toBeTruthy();
  });

  it("oklarla geziliyor; yanıt kutusunda ok yazıya ait", async () => {
    await page([given("a", "question"), given("b", "failed")]);
    const list = screen.getByRole("region", { name: "İşler" });
    fireEvent.keyDown(list, { key: "ArrowDown" });
    await settle();
    expect(shown()).toBe("b");
    expect(document.activeElement).toBe(row("b"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    await settle();
    expect(shown()).toBe("a");
    fireEvent.keyDown(field("Yanıtınızı yazın"), { key: "ArrowDown" });
    expect(shown()).toBe("a");
    // Ayrıntıdaki metne tıklanınca odak oraya geçiyor: oklar onu kaydırıyor.
    expect(detail()!.tabIndex).toBe(-1);
    fireEvent.keyDown(detail()!, { key: "ArrowDown" });
    expect(shown()).toBe("a");
  });

  it("süre çalışırken kendiliğinden ilerliyor", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    await page([given("a", "running")]);
    expect(rows()[0].querySelector(".jobs-time")!.textContent).toBe("14 dk");
    act(() => void vi.advanceTimersByTime(60_000));
    expect(rows()[0].querySelector(".jobs-time")!.textContent).toBe("15 dk");
  });
});

describe("sürükleyerek sıralamak", () => {
  const drag = (from: string) => {
    const dt = dataTransfer();
    fireEvent.dragStart(row(from), { dataTransfer: dt });
    return (to: string, after = false) => {
      withRect(row(to), { top: 0, width: 300, height: 34 });
      return dragOverAt(row(to), dt, 10, after ? 30 : 2);
    };
  };

  beforeEach(() =>
    page([given("a", "running"), job("b"), job("c"), job("d", { state: "notReady" })]),
  );

  it("bekleyenlerin arasına ve sona; işaret bırakılacak yerde", async () => {
    let over = drag("d");
    expect(over("b")).toBe(true);
    expect(row("b").dataset.drop).toBe("before");
    fireEvent.drop(row("b"));
    expect(row("b").dataset.drop).toBe(undefined);
    over = drag("b");
    over("d", true);
    expect(row("d").dataset.drop).toBe("after");
    fireEvent.drop(row("d"));
    expect(h.calls).toEqual([
      ["move", "d", "b"],
      ["move", "b", null],
    ]);
  });

  it("başlamış işin önüne bırakılamıyor, başlamış iş sürüklenmiyor", () => {
    expect(drag("c")("a")).toBe(false);
    expect(row("a").dataset.drop).toBe(undefined);
    fireEvent.drop(row("a"));
    expect(h.calls).toEqual([]);
    expect(rows().map((el) => el.draggable)).toEqual([false, true, true, true]);
  });

  it("süzülmüş listede sürüklenmiyor: görünmeyen satırlar var", () => {
    fireEvent.click(screen.getByText("Sizi bekliyor"));
    expect(rows().map((el) => el.draggable)).toEqual([false]);
  });
});

describe("Claude'un sorusu", () => {
  const ask = (question: string, labels: string[], multi = false) => ({
    question,
    multi,
    options: labels.map((label) => ({ label, description: `${label} açıklaması` })),
  });

  it("tek sorunun seçeneğine basmak yanıtlıyor", async () => {
    h.details.a = { questions: [ask("Hangi tarih?", ["Dönem", "Düzenleme"])] };
    await page([given("a", "question")]);
    expect(detail()!.textContent).toContain("Hangi tarih?");
    expect(button("Dönem").title).toBe("Dönem açıklaması");
    await click(button("Dönem"));
    expect(acts()).toEqual([["a", "answer", "Dönem"]]);
  });

  it("seçeneğe basınca kutuya yazılmış not da gidiyor", async () => {
    h.details.a = { questions: [ask("Hangi tarih?", ["Dönem"])], send: "eski yanıt" };
    await page([given("a", "question")]);
    await click(button("Dönem"));
    type(field("Yanıtınızı yazın"), "yıl sonu hariç");
    await click(button("Dönem"));
    expect(acts().map(([, , text]) => text)).toEqual(["Dönem", "Dönem\nyıl sonu hariç"]);
  });

  it("birden çok soruda seçilenler topluca gidiyor", async () => {
    h.details.a = {
      questions: [ask("Hangisi?", ["A", "B"]), ask("Neler?", ["x", "y"], true)],
    };
    await page([given("a", "question")]);
    for (const name of ["A", "B", "x", "y"]) fireEvent.click(button(name));
    expect(button("A").getAttribute("aria-pressed")).toBe("false");
    type(field("Yanıtınızı yazın"), "kısa tut");
    await click(button("Gönder"));
    expect(acts()).toEqual([["a", "answer", "Hangisi? B\nNeler? x, y\nkısa tut"]]);
  });

  it("düz yazı soru: Enter gönderiyor, Shift+Enter satır; boş yanıt gitmiyor", async () => {
    h.details.a = { said: "Tarih **hangisi** olsun?" };
    await page([given("a", "question")]);
    expect(detail()!.querySelector("strong")!.textContent).toBe("hangisi");
    // Aynı metin "Son mesaj" başlığıyla yinelenmiyor.
    expect(within(detail()!).queryByText("Son mesaj")).toBe(null);
    const box = field("Yanıtınızı yazın");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByRole("alert").textContent).toBe("Önce yanıtı yazın");
    type(box, "Dönem sonu");
    expect(screen.queryByRole("alert")).toBe(null);
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    // macOS'ta harf birleştirmeyi bitiren Enter.
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 });
    expect(acts()).toEqual([]);
    fireEvent.keyDown(box, { key: "Enter" });
    await settle();
    expect(acts()).toEqual([["a", "answer", "Dönem sonu"]]);
    expect(box.value).toBe("");
  });

  it("yazılan yanıt başka işe bakıp dönünce duruyor", async () => {
    await page([given("a", "question"), given("b", "running")]);
    type(field("Yanıtınızı yazın"), "yarım");
    await click(row("b"));
    await click(row("a"));
    expect(field("Yanıtınızı yazın").value).toBe("yarım");
  });

  it("iletilemeyen yanıt sebebiyle birlikte kutuda", async () => {
    h.details.a = { said: "Hangisi?", send: "Dönem sonu" };
    await page([given("a", "question", { problem: { code: "timeout", text: "" } })]);
    expect(detail()!.textContent).toContain(
      "Yanıtınız iletilemedi, metni burada duruyor. Claude yanıt vermedi.",
    );
    expect(field("Yanıtınızı yazın").value).toBe("Dönem sonu");
  });

  it("session başka bir yerde açıksa yanıt oradan", async () => {
    h.details.a = { questions: [ask("Hangisi?", ["A"])] };
    await page([given("a", "question", { open: true })]);
    expect(screen.queryByLabelText("Yanıtınızı yazın")).toBe(null);
    expect((button("A") as HTMLButtonElement).disabled).toBe(true);
    expect(detail()!.textContent).toContain("Orada yanıtlayın");
  });
});

describe("neyi beklediği", () => {
  it("izin: komutun kendisi; izin yalnızca sekmede", async () => {
    h.details.a = { tool: { name: "Bash", detail: "npm test" } };
    await page([given("a", "permission")]);
    expect(detail()!.querySelector("code")!.textContent).toBe("npm test");
    expect(detail()!.textContent).toContain("Claude şu komut için izin istiyor:");
    expect(buttons()).toEqual(["Sekmede yanıtla", "Durdur"]);
  });

  it("plan biçimiyle", async () => {
    h.details.a = { plan: "# Adımlar\n\n1. Tablo" };
    await page([given("a", "plan")]);
    expect(detail()!.querySelector(".md-heading")!.textContent).toBe("Adımlar");
    expect(buttons()).toEqual(["Sekmede yanıtla", "Durdur"]);
  });

  it("süre sınırı ve sürdürme; sohbeti silinmişse baştan", async () => {
    await page([given("a", "interrupted", { problem: { code: "timeLimit", text: "" } })]);
    expect(detail()!.querySelector(".jobs-why")!.textContent).toBe(
      "Süre sınırına ulaştı. Kaldığı yerden sürdürebilirsiniz.",
    );
    act(() =>
      useJobs.setState({
        view: view([given("a", "interrupted", { problem: { code: "talk", text: "" } })]),
      }),
    );
    await settle();
    expect(detail()!.querySelector(".jobs-why")!.textContent).toBe("Sürdürülecek sohbet silinmiş.");
    await click(button("Baştan başlat"));
    expect(acts()).toEqual([["a", "resume"]]);
  });

  it("kullanım sınırı: ne zaman süreceği", async () => {
    await page([given("a", "limit", { resetsAt: Date.now() + 60_000 })]);
    expect(detail()!.querySelector(".jobs-why")!.textContent).toMatch(
      /^Sınır sıfırlanınca \(.*\d\d:\d\d\) kendiliğinden sürer\.$/,
    );
  });

  it("oturum açılmamışsa komutu; sekmeye yazılıyor, çalıştırılmıyor", async () => {
    await page([job("a", { state: "notReady", problem: { code: "login", text: "" } })]);
    expect(detail()!.querySelector("code")!.textContent).toBe("claude auth login");
    // Önce komut; kendiliğinden de yinelenen deneme geride duruyor.
    const primary = [...detail()!.querySelectorAll("button.primary")].map((el) => el.textContent);
    expect(primary).toEqual(["Sekmeye yaz"]);
    await click(button("Sekmeye yaz"));
    expect(useStore.getState().groups[0].tabs).toHaveLength(2);
    expect(useStore.getState().ui.page).toBe(null);
  });

  it("klasör tanıtılmamışsa Claude'un sorusunda ne seçileceği de yazıyor", async () => {
    await page([job("a", { state: "notReady", problem: { code: "trust", text: "" } })]);
    expect(detail()!.querySelector(".jobs-command")!.textContent).toBe(
      "claudeClaude sorunca “Yes, I trust this folder” satırını seçin.Sekmeye yaz",
    );
  });

  it("önüne iş alınmış takılı iş: sırası gelmeden denenemiyor, sebebi yazıyor", async () => {
    const problem = { code: "login", text: "" } as const;
    await page([job("b"), job("a", { state: "notReady", problem, wait: "turn", ahead: "b" })]);
    await click(row("a"));
    expect(detail()!.querySelector(".jobs-why")!.textContent).toMatch(/“b” bitince başlar\.$/);
    expect((button("Yeniden dene") as HTMLButtonElement).disabled).toBe(true);
  });

  it("session'ı bilinmeyen iş baştan başlatılıyor; sürecek bir sohbet yok", async () => {
    const lost = (state: JobState) => job("a", { state, problem: { code: "lost", text: "" } });
    for (const state of ["interrupted", "unknown", "failed"] as const) {
      await page([lost(state)]);
      expect(detail()!.querySelector(".jobs-why")!.textContent).toBe("Claude iş bitmeden kapandı.");
      expect(buttons()[0]).toBe("Baştan başlat");
      expect(buttons()).not.toContain("Durdur");
      cleanup();
      useJobs.setState({ chosen: null, view: null });
    }
  });

  it("son hareket, işten haber gelmezken de ilerliyor", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    await page([given("a", "running", { movedAt: Date.now() - 60_000 })]);
    expect(detail()!.textContent).toContain("1 dk önce");
    act(() => void vi.advanceTimersByTime(20 * 60_000));
    expect(detail()!.textContent).toContain("21 dk önce");
  });
});

describe("düğmeler", () => {
  it("duruma göre", async () => {
    const of = async (one: JobView, patch: Partial<JobsView> = {}) => {
      h.calls = [];
      await page([one, job("sonraki")], patch);
      await click(row(one.title));
      const list = buttons();
      cleanup();
      useJobs.setState({ chosen: null, view: null });
      return list;
    };
    expect(await of(given("a", "running"))).toEqual(["Sekmede aç", "Durdur"]);
    expect(await of(given("a", "question"))).toEqual(["Sekmede aç", "Bitti say", "Durdur"]);
    expect(await of(given("a", "failed"))).toEqual(["Sürdür", "Bitti say", "Atla", "Sekmede aç"]);
    expect(await of(job("a", { state: "notReady" }))).toEqual(["Yeniden dene", "Düzenle", "Atla"]);
    expect(await of(job("a", { wait: "approval", askFirst: true }))).toEqual([
      "Başlat",
      "Atla",
      "Düzenle",
    ]);
    expect(await of(job("a", { wait: "slot" }))).toEqual([
      "Şimdi başlat",
      "Düzenle",
      "Aşağı",
      "Çıkar",
    ]);
    // Duraklatılmış sırada başlatmak yok: önce sıra sürdürülüyor.
    expect(await of(job("a", { wait: "paused" }), { paused: true })).not.toContain("Şimdi başlat");
    expect(await of(given("a", "skipped"))).toEqual(["Yeniden ekle", "Sohbeti gör"]);
    expect(await of(job("a", { state: "starting" }))).toEqual([]);
  });

  it("verildiği sohbet sekmede açıksa o sekmeye götürüyor", async () => {
    const run = { tabId: "Survey-1", groupId: "Survey", tool: "claude", sessionId: S1 };
    useAgents.setState({ runs: { "Survey-1": run as never } });
    const held = { place: "session", targetId: S1, open: true, wait: "session" } as const;
    await page([job("a", held)]);
    expect(buttons()).toEqual(["Sekmeye git", "Düzenle", "Çıkar"]);
    await click(button("Sekmeye git"));
    expect(useStore.getState().activeTab()?.tab.id).toBe("Survey-1");
    // Claude uygulamasında açıksa gidilecek bir sekme yok.
    act(() => useAgents.setState({ runs: {} }));
    expect(buttons()).toEqual(["Düzenle", "Çıkar"]);
  });

  it("istek yoldayken bekliyorlar", async () => {
    await page([given("a", "running", { busy: true })]);
    expect((button("Durdur") as HTMLButtonElement).disabled).toBe(true);
    expect((button("Sekmede aç") as HTMLButtonElement).disabled).toBe(false);
  });

  it("biten işin sonucu, sohbeti ve devamı", async () => {
    h.details.a = { result: "Eklendi: `Fatura.cs`", said: "son" };
    await page([given("a", "done", { tokens: 31_204 })]);
    expect(within(detail()!).getByText("Fatura.cs").tagName).toBe("CODE");
    expect(detail()!.textContent).toContain("31 bin çıktı");
    expect(within(detail()!).queryByText("Son mesaj")).toBe(null);
    await click(button("Sohbeti gör"));
    expect(detail()!.textContent).toContain("Bütün sohbet");
    await click(button("İşe dön"));
    await click(button("Devam işi ekle"));
    expect(useJobs.getState().forms.new).toMatchObject({ place: "session", sessionId: "s-a" });
  });

  it("sıradaki işi çıkarınca geri alınabiliyor", async () => {
    await page([job("a"), job("b", { ahead: "a", wait: "turn" })]);
    await click(row("b"));
    h.view = view([job("a")]);
    await click(button("Çıkar"));
    expect(acts()).toEqual([["b", "remove"]]);
    expect(shown()).toBe("a");
    expect(useStore.getState().ui.toast?.action?.label).toBe("Geri al");
  });

  it("çift tıklama yerine gelen komşuyu da çıkarmıyor", async () => {
    await page([job("a"), job("b", { ahead: "a", wait: "turn" })]);
    fireEvent.click(button("Çıkar"), { detail: 1 });
    fireEvent.click(button("Çıkar"), { detail: 2 });
    await settle();
    expect(acts()).toEqual([["a", "remove"]]);
  });

  it("projenin satırı bütün sonuçları gösteriyor", async () => {
    h.details = { a: { result: "ilk" }, b: { result: null } };
    await page([given("a", "done"), given("b", "done"), given("c", "running")]);
    await click(document.querySelector(".jobs-head")!);
    expect(shown()).toBe("Portal");
    const sections = [...detail()!.querySelectorAll("section")].map((el) => el.textContent);
    expect(sections).toEqual(["ailk", "bClaude bir sonuç yazmadı."]);
    expect(buttons()).toEqual(["Hepsini kopyala", "Yeni iş"]);
  });
});

describe("sıra", () => {
  it("duraklatılıyor ve sürdürülüyor", async () => {
    await page([given("a", "running")]);
    h.view = view([given("a", "running")], { paused: true, at: Date.now() + 1 });
    await click(screen.getByRole("button", { name: /^Sırayı duraklat/ }));
    await click(screen.getByRole("button", { name: "Sırayı sürdür" }));
    expect(h.calls).toEqual([
      ["pause", true],
      ["pause", false],
    ]);
  });

  it("yeniden açılınca sebebi şeritte; elle duraklatılınca şerit yok", async () => {
    await page([job("b")], { paused: true, reopened: ["Fatura"] });
    expect(document.querySelector(".jobs-strip")!.textContent).toContain("“Fatura” bitti");
    cleanup();
    await page([job("b")], { paused: true, at: Date.now() + 1 });
    expect(document.querySelector(".jobs-strip")).toBe(null);
  });

  it("başka bir N-Terminal yürütüyorsa yalnızca görünüyor ve tazeleniyor", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await page([job("a"), given("b", "done")], { readOnly: true, trouble: "elsewhere" });
    expect(document.querySelector(".jobs-strip")!.textContent).toContain("başka bir N-Terminal");
    expect(rows()[0].draggable).toBe(false);
    for (const name of [/^Sırayı duraklat/, "Yeni iş", "Şimdi başlat", "Çıkar"]) {
      expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled, `${name}`).toBe(true);
    }
    const before = h.reads;
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(h.reads).toBe(before + 1);
  });

  it("dosyası okunmayan sıra boş görünmüyor, nedeni şeritte", async () => {
    for (const [trouble, text] of [
      ["unreadable", "okunamıyor"],
      ["newer", "daha yeni bir N-Terminal"],
    ] as const) {
      await page([], { readOnly: true, trouble });
      expect(document.querySelector(".jobs-strip")!.textContent).toContain(text);
      expect(screen.queryByText("Henüz iş yok.")).toBe(null);
      cleanup();
    }
  });

  it("diske yazılamayan sıra söyleniyor, kullanılabiliyor", async () => {
    await page([job("a")], { trouble: "unsaved" });
    expect(document.querySelector(".jobs-strip")!.textContent).toContain("diske yazılamıyor");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Yeni iş" }).disabled).toBe(false);
  });
});

describe("dar sayfa", () => {
  beforeEach(narrow);

  it("ayrıntı satıra basınca listenin üstünde; Esc ve geri düğmesi satıra dönüyor", async () => {
    await page([given("a", "running"), given("b", "done")]);
    expect(detail()).toBe(null);
    for (const back of [
      () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }),
      () => fireEvent.click(button("Listeye dön")),
    ]) {
      await click(row("b"));
      expect(shown()).toBe("b");
      expect(document.activeElement).toBe(button("Listeye dön"));
      back();
      expect(detail()).toBe(null);
      expect(document.activeElement).toBe(row("b"));
      expect(useStore.getState().ui.page).toBe("jobs");
    }
  });

  it("iş listesi hazırken açılınca da liste görünüyor, üstünde ayrıntı yok", async () => {
    useJobs.setState({ view: view([given("a", "question")]) });
    await page([given("a", "question")]);
    expect(rows()).toHaveLength(1);
    expect(detail()).toBe(null);
  });

  it("iş yokken form listenin yerinde", async () => {
    h.setup = { ...READY };
    await page([]);
    expect(document.querySelector(".jobs-list")).toBe(null);
    expect(shown()).toBe("Yeni iş");
    expect(screen.queryByText("Listeye dön")).toBe(null);
  });
});

const READY: JobSetup = {
  installed: true,
  recent: true,
  version: "2.1.358",
  login: true,
  disabled: false,
  trusted: true,
};

describe("kurulum", () => {
  const steps = () =>
    [...detail()!.querySelectorAll("li")].map((el) => el.querySelector("p")!.textContent);

  it("eksikler sırayla; tamamlanan işaretli kalıyor, bitince ilk iş", async () => {
    setPlatform("macos");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    h.setup = { ...READY, installed: false, login: false };
    await page([]);
    expect(shown()).toBe("İşler için kurulum");
    expect(steps()).toEqual(["Claude Code'u kur", "Oturum aç"]);
    const command = () => detail()!.querySelector("code")?.textContent;
    expect(command()).toContain("install.sh");

    const look = () => act(async () => void vi.advanceTimersByTime(4000));
    h.setup = { ...READY, login: false };
    await look();
    expect(command()).toBe("claude auth login");
    expect(steps()).toEqual(["Claude Code'u kur", "Oturum aç"]);
    h.setup = READY;
    await look();
    expect(shown()).toBe("Hazır");
    await click(button("İlk işi ekle"));
    expect(shown()).toBe("Yeni iş");
    setPlatform("windows");
  });

  it("her şey hazırsa doğrudan form", async () => {
    h.setup = READY;
    await page([]);
    expect(shown()).toBe("Yeni iş");
    // Dönülecek bir liste yok.
    expect(screen.queryByText("Vazgeç")).toBe(null);
  });
});

describe("form", () => {
  const open = async (jobs: JobView[] = [given("a", "done")]) => {
    await page(jobs);
    await click(screen.getByRole("button", { name: "Yeni iş" }));
  };
  const submit = () => detail()!.querySelector<HTMLButtonElement>("button[type=submit]")!;
  const added = () => h.calls.find(([name]) => name === "add")?.[1] as JobTask[];

  it("yer boşsa 'Başlat', değilse 'Sıraya ekle'; metin gidiyor", async () => {
    await open();
    expect(document.activeElement).toBe(field("İş"));
    expect(submit().textContent).toBe("Başlat");
    fireEvent.click(field("Başlamadan bana sor"));
    expect(submit().textContent).toBe("Sıraya ekle");
    type(field("İş"), "Fatura ekranını yap");
    h.view = view([given("a", "done"), job("yeni")], { at: Date.now() + 1 });
    await click(submit());
    expect(added()).toEqual([
      expect.objectContaining({
        text: "Fatura ekranını yap",
        cwd: "/w/web",
        groupId: "Portal",
        place: "new",
        askFirst: true,
        withPrevious: true,
        limitMin: 120,
      }),
    ]);
    expect(shown()).toBe("yeni");
  });

  it("menüden açılınca da odak metin kutusunda", async () => {
    useJobs.setState({ view: view([given("a", "done")]) });
    h.view = view([given("a", "done")]);
    // Kapanan menü odağı açıldığı satıra, sayfa çizildikten sonra veriyor.
    const both = (menu: boolean) => (
      <>
        <button type="button">Session satırı</button>
        {menu ? <ContextMenu state={{ x: 0, y: 0, entries: [] }} onClose={() => {}} /> : <JobsPage />}
      </>
    );
    const { rerender } = render(<button type="button">Session satırı</button>);
    screen.getByText("Session satırı").focus();
    rerender(both(true));
    act(() => screen.getByText("Session satırı").focus());
    rerender(both(true));
    act(() => newJob());
    rerender(both(false));
    await settle();
    expect(document.activeElement).toBe(field("İş"));
  });

  it("boş iş eklenmiyor, sebebi yazıyor; Ctrl+Enter ekliyor", async () => {
    await open();
    await click(submit());
    expect(screen.getByRole("alert").textContent).toBe("Önce işi yazın");
    expect(added()).toBe(undefined);
    type(field("İş"), "Testler");
    fireEvent.keyDown(field("İş"), { key: "Enter", ctrlKey: true });
    await settle();
    expect(added()).toHaveLength(1);
  });

  it("numaralı liste ayrı işlere bölünüyor", async () => {
    await open();
    type(field("İş"), "1. Fatura\n2. Testler");
    fireEvent.click(field("2 madde var, her biri ayrı iş olsun"));
    expect(submit().textContent).toBe("2 işi sıraya ekle");
    expect(screen.queryByLabelText("Ad")).toBe(null);
    await click(submit());
    expect(added().map(({ title, text }) => [title, text])).toEqual([
      ["Fatura", "Fatura"],
      ["Testler", "Testler"],
    ]);
  });

  it("proje değişince seçili session bırakılıyor", async () => {
    const session = { tool: "claude", id: S1, title: "Eski sohbet", cwd: "/w/web/alt" };
    const keys = { folderKey: "/w/web/alt", root: "/w/web", rootKey: "/w/web", updatedAt: 1 };
    useAgents.setState({
      scan: { revision: "1", tools: ["claude"], folders: [], sessions: [{ ...session, ...keys }] },
    } as never);
    await open();
    const place = field("Nerede");
    type(place, S1);
    await settle();
    // Session kendi klasöründe sürüyor.
    expect(useJobs.getState().forms.new).toMatchObject({
      place: "session",
      sessionId: S1,
      cwd: "/w/web/alt",
    });
    const survey = [...field("Proje").querySelectorAll("option")].find(
      (el) => el.textContent === "Survey",
    )!;
    type(field("Proje"), survey.value);
    await settle();
    expect(useJobs.getState().forms.new).toMatchObject({
      place: "new",
      sessionId: null,
      cwd: "/w/anket",
      groupId: "Survey",
    });
    // Öteki projenin session'ı listede değil.
    expect(place.textContent).not.toContain("Eski sohbet");
  });

  it("alt klasördeki sekme projenin köküyle açılıyor", async () => {
    h.spot = { folder: "/w/kök" };
    await open();
    expect(useJobs.getState().forms.new?.cwd).toBe("/w/kök");
  });

  it("açık session seçilince hemen başlamayacağı düğmeden belli", async () => {
    const chosen = { tool: "claude", id: S1, title: "Açık", open: "elsewhere" };
    const keys = { cwd: "/w/web", folderKey: "/w/web", rootKey: "/w/web", updatedAt: 1 };
    useAgents.setState({
      scan: { revision: "1", tools: ["claude"], folders: [], sessions: [{ ...chosen, ...keys }] },
    } as never);
    await open();
    type(field("Nerede"), S1);
    await settle();
    expect(submit().textContent).toBe("Sıraya ekle");
  });

  it("vazgeçince önceki işe dönüyor", async () => {
    await open();
    await click(button("Vazgeç"));
    expect(shown()).toBe("a");
  });

  it("düzenlemek: metni dolu geliyor, kaydediyor", async () => {
    h.details.b = { task: task({ text: "Eski metin", permission: "plan" }) };
    await page([given("a", "running"), job("b", { ahead: "a", wait: "turn" })]);
    await click(row("b"));
    await click(button("Düzenle"));
    expect(shown()).toBe("İşi düzenle");
    expect(field("İş").value).toBe("Eski metin");
    // Varsayılandan ayrılan seçenek katlı kalmıyor.
    const [more, note] = detail()!.querySelectorAll("details");
    expect([more.open, note.open]).toEqual([true, false]);
    type(field("İş"), "Yeni metin");
    await click(submit());
    expect(h.calls).toEqual([
      ["edit", "b", expect.objectContaining({ text: "Yeni metin", permission: "plan" })],
    ]);
    expect(shown()).toBe("b");
  });
});

describe("simgesi", () => {
  it("bekleyenlerin sayısı rayda ve klasik başlıkta", () => {
    useJobs.setState({ view: view([given("a", "question"), given("b", "failed"), job("c")]) });
    const look = (patch: object) =>
      useStore.setState({ settings: { ...settings, appearance: { ...settings.appearance, ...patch } } });
    look({ design: "kokpit", railExpanded: false });
    const rail = render(<GroupRail />);
    const name = "İşler (2 iş sizi bekliyor)";
    const tool = screen.getByRole("button", { name });
    expect(tool.querySelector(".jobs-badge")!.textContent).toBe("2");
    fireEvent.click(tool);
    expect(useStore.getState().ui.page).toBe("jobs");
    rail.unmount();
    look({ design: "classic", sidebarCollapsed: false });
    render(<GroupSidebar />);
    const head = screen.getByRole("button", { name });
    expect(head.getAttribute("aria-pressed")).toBe("true");
    act(() => useJobs.setState({ view: view([given("b", "running")]) }));
    expect(head.querySelector(".jobs-badge")).toBe(null);
    expect(head.getAttribute("aria-label")).toBe("İşler");
  });
});
