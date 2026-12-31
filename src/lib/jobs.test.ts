import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Group, JobNotice, JobSetup, JobView } from "../types";
import { setLanguage } from "./i18n";
import {
  answerText,
  defaultNote,
  dropTarget,
  durationText,
  firstJob,
  foldedCount,
  isWaiting,
  jobLook,
  jobProjects,
  limitText,
  missingStep,
  moveTarget,
  needsUser,
  noticeText,
  problemText,
  reopenedText,
  setupSteps,
  shortCount,
  splitItems,
  waitReason,
  withCurrent,
  workedMs,
  type JobRow,
} from "./jobs";

/**
 * İşler sayfasının kuralları.
 *
 * Yanlışın iki pahalı hâli var: kullanıcıyı bekleyen işin "bekleyen"
 * sayılmaması (sıra sessizce duruyor) ve başlamış bir işin taşınabilir
 * görünmesi (sıra Rust'takinden ayrılıyor).
 */

beforeEach(() => setLanguage("tr"));
afterEach(() => setLanguage("tr"));

function job(id: string, patch: Partial<JobView> = {}): JobView {
  return {
    id,
    title: id.toUpperCase(),
    cwd: "C:\\is\\web",
    groupId: null,
    project: "c:/is/web",
    projectPath: "C:\\is\\web",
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

const done = (id: string) => job(id, { state: "done", sessionId: `s-${id}` });
const running = (id: string) => job(id, { state: "running", sessionId: `s-${id}` });
const group = (id: string, name: string) => ({ id, name, color: null, tabs: [] }) as unknown as Group;
const rowsOf = (...jobs: JobView[]): JobRow[] => jobProjects(jobs, [])[0].rows;

describe("durumun adı", () => {
  const label = (patch: Partial<JobView>, paused = false) => jobLook(job("a", patch), paused).label;

  it("sıradaki işin adı neyi beklediği", () => {
    expect(label({ wait: "turn", ahead: "b" })).toBe("jobs.after");
    // Önündeki iş silinmiş ya da bitmişse beklenecek bir ad yok.
    expect(label({ wait: "turn" })).toBe("jobs.queued");
    expect(label({ wait: "slot" })).toBe("jobs.waitSlot");
    expect(label({ wait: "folder" })).toBe("jobs.waitFolder");
    expect(label({ wait: null })).toBe("jobs.queued");
  });

  it("duraklatılmış sırada 'bitince' denmiyor: önündeki bitse de başlamayacak", () => {
    expect(label({ wait: "turn", ahead: "b" }, true)).toBe("jobs.paused");
    expect(label({ state: "running" }, true)).toBe("jobs.running");
  });

  it("onay isteyen iş sırası gelene kadar kendi adıyla", () => {
    expect(label({ askFirst: true, wait: "turn", ahead: "b" })).toBe("jobs.askFirst");
    expect(label({ askFirst: true, wait: "approval" })).toBe("jobs.approval");
    expect(label({ askFirst: true, wait: "session" })).toBe("jobs.sessionOpen");
  });

  it("tanınmayan durum 'Bilinmiyor'", () => {
    expect(label({ state: "yeni" as never })).toBe("jobs.unknown");
  });
});

describe("kullanıcıyı bekleyen", () => {
  it("soru, izin, plan, onay ve takılanlar; çalışan ve sıradaki değil", () => {
    for (const state of [
      "question",
      "permission",
      "plan",
      "notReady",
      "sessionOpen",
      "failed",
      "interrupted",
      "stopped",
      "unknown",
    ] as const) {
      expect(needsUser(job("a", { state })), state).toBe(true);
    }
    expect(needsUser(job("a", { wait: "approval" }))).toBe(true);
    expect(needsUser(job("a", { wait: "session" }))).toBe(true);
    for (const patch of [
      { state: "running" as const },
      { state: "starting" as const },
      { state: "done" as const },
      { wait: "turn" as const, ahead: "b" },
      { wait: "slot" as const },
    ]) {
      expect(needsUser(job("a", patch)), JSON.stringify(patch)).toBe(false);
    }
  });

  it("sınıra takılan iş kendiliğinden sürecekse beklemiyor", () => {
    expect(needsUser(job("a", { state: "limit", resetsAt: 5 }))).toBe(false);
    expect(needsUser(job("a", { state: "limit" }))).toBe(true);
  });
});

describe("neden bekliyor", () => {
  it("beklediği işin adıyla; duraklatılmışsa sebep o", () => {
    const held = job("b", { wait: "turn", ahead: "a" });
    expect(waitReason(held, false, "Fatura")).toBe("“Fatura” bitince başlar.");
    expect(waitReason(held, true, "Fatura")).toBe("Sıra duraklatıldı.");
    expect(waitReason(running("a"), false)).toBe(null);
  });

  it("onay isteyen iş duraklatılmış sırada da soracağını söylüyor", () => {
    expect(waitReason(job("a", { askFirst: true, wait: "turn" }), true)).toBe(
      "Sırası gelince size soracak.",
    );
  });
});

describe("açılıştaki açıklama", () => {
  it("biten yoksa, tekse ve çoksa", () => {
    expect(reopenedText([])).toBe("N-Terminal yeniden açıldı, sıra duraklatıldı.");
    expect(reopenedText(["A"])).toContain("“A” bitti");
    const four = reopenedText(["A", "B", "C", "D"]);
    expect(four).toContain("4 iş bitti: A, B, C….");
  });
});

it("Claude'un kendi iletisi olduğu gibi; boşsa söyleniyor", () => {
  expect(problemText({ code: "claude", text: "API Error: 500" })).toBe("API Error: 500");
  expect(problemText({ code: "claude", text: "" })).toBe("Claude nedenini yazmadı.");
  expect(problemText({ code: "old", text: "2.1.100" })).toContain("2.1.100");
});

describe("seçenekli sorunun yanıtı", () => {
  const ask = (question: string, multi = false) => ({ question, multi, options: [] });

  it("tek soruda yalnızca seçilen", () => {
    expect(answerText([ask("Hangisi?")], [["Dönem"]], "")).toBe("Dönem");
    expect(answerText([ask("Hangileri?", true)], [["A", "B"]], " kısa tut ")).toBe("A, B\nkısa tut");
  });

  it("birden çok soruda sorusuyla; boş bırakılan yazılmıyor", () => {
    const questions = [ask("Hangisi?"), ask("Ne zaman?"), ask("Kim?")];
    expect(answerText(questions, [["A"], [], ["Ben"]], "")).toBe("Hangisi? A\nKim? Ben");
    expect(answerText(questions, [], "  ")).toBe("");
  });
});

describe("süre ve token", () => {
  it("çalışırken görüntünün anından ilerliyor, beklerken duruyor", () => {
    const shown = { ...running("a"), workedMs: 60_000 };
    expect(workedMs(shown, 1000, 31_000)).toBe(90_000);
    expect(workedMs({ ...shown, state: "question" }, 1000, 31_000)).toBe(60_000);
    // Saat görüntüden geride: süre geri gitmiyor.
    expect(workedMs(shown, 5000, 1000)).toBe(60_000);
  });

  it("sınır yalnızca bitmemiş işte yazıyor", () => {
    const worked = { ...running("a"), workedMs: 14 * 60_000 };
    expect(durationText(worked, 0, 0)).toBe("14 dk (sınır 2 saat)");
    expect(durationText({ ...worked, limitMin: 0 }, 0, 0)).toBe("14 dk");
    expect(durationText({ ...worked, state: "done" }, 0, 0)).toBe("14 dk");
  });

  it("sınırın yazımı", () => {
    expect([0, 30, 60, 90, 120].map(limitText)).toEqual([
      "Sınırsız",
      "30 dakika",
      "1 saat",
      "90 dakika",
      "2 saat",
    ]);
  });

  it("token Türkçede 'bin': 'B' bayt sanılıyor", () => {
    expect([850, 1500, 31_204].map(shortCount)).toEqual(["850", "1,5 bin", "31 bin"]);
    setLanguage("en");
    expect([850, 1500, 31_204].map(shortCount)).toEqual(["850", "1.5K", "31K"]);
  });
});

describe("projeler", () => {
  it("grubun adıyla; işi süren üstte, aralarında grupların sırası", () => {
    const at = (project: string, groupId: string | null, patch: Partial<JobView>) =>
      job(project, { project, projectPath: `C:\\is\\${project}`, groupId, ...patch });
    const groups = [group("g1", "Portal"), group("g2", "Survey")];
    const projects = jobProjects(
      [
        at("api", "g1", { state: "done" }),
        at("anket", "g2", {}),
        at("eski", null, {}),
        at("web", "g1", {}),
      ],
      groups,
    );
    expect(projects.map(({ name }) => name)).toEqual(["Portal", "Survey", "eski", "Portal"]);
    expect(projects.map(({ key }) => key)).toEqual(["web", "anket", "eski", "api"]);
  });

  it("silinen gruptan sonra projenin başka işinin grubu, o da yoksa klasörün adı", () => {
    const jobs = [job("a", { groupId: "g1" }), job("b", { groupId: "yok" })];
    expect(jobProjects(jobs, [group("g1", "Portal")])[0].name).toBe("Portal");
    expect(jobProjects(jobs, [])[0].name).toBe("web");
  });

  it("beklediği işin yeri", () => {
    const rows = rowsOf(running("a"), job("b", { ahead: "a" }), job("c", { ahead: "b" }));
    expect(rows.map(({ n, after }) => [n, after])).toEqual([
      [1, null],
      [2, 1],
      [3, 2],
    ]);
  });

  it("biten işler: ikiden çoksa katlanıyor, sonuncusu hep görünüyor", () => {
    expect(foldedCount(rowsOf(done("a"), done("b"), running("c")))).toBe(0);
    expect(foldedCount(rowsOf(done("a"), done("b"), done("c"), running("d")))).toBe(2);
    expect(foldedCount(rowsOf(done("a"), done("b"), done("c"), done("d")))).toBe(3);
    expect(foldedCount(rowsOf(running("a"), done("b"), done("c"), done("d")))).toBe(0);
  });

  it("açılışta seçili: bekleyen, yoksa çalışan, yoksa ilk görünen satır", () => {
    const asking = job("q", { state: "question", sessionId: "s", project: "x" });
    const first = (...jobs: JobView[]) => firstJob(jobProjects(jobs, []))?.id;
    expect(first(running("a"), asking)).toBe("q");
    expect(first(done("a"), running("b"), job("c"))).toBe("b");
    expect(first(done("a"), done("b"), done("c"))).toBe("c");
    expect(first()).toBe(undefined);
  });
});

describe("sıralama", () => {
  const rows = rowsOf(done("a"), running("b"), job("c"), job("d"), job("e"));

  it("bekleyen iş öteki bekleyenlerin arasına ve sona", () => {
    expect(dropTarget(rows, "e", 2)).toBe("c");
    expect(dropTarget(rows, "c", 4)).toBe("e");
    expect(dropTarget(rows, "c", 5)).toBe(null);
  });

  it("kendi yerine, başlamış işin önüne ve sınırın dışına bırakılamıyor", () => {
    expect(dropTarget(rows, "d", 3)).toBe(undefined);
    expect(dropTarget(rows, "d", 4)).toBe(undefined);
    expect(dropTarget(rows, "d", 1)).toBe(undefined);
    expect(dropTarget(rows, "d", 0)).toBe(undefined);
    expect(dropTarget(rows, "d", 6)).toBe(undefined);
    expect(dropTarget(rows, "yok", 3)).toBe(undefined);
  });

  it("başlamış iş taşınamıyor", () => {
    expect(isWaiting(rows[1].job)).toBe(false);
    expect(isWaiting(job("x", { state: "starting" }))).toBe(false);
    expect(isWaiting(job("x", { state: "unknown" }))).toBe(false);
    // Hazır olmadığı için hiç başlayamamış iş sırada sayılıyor.
    expect(isWaiting(job("x", { state: "notReady" }))).toBe(true);
    expect(dropTarget(rows, "b", 4)).toBe(undefined);
  });

  it("bir yukarı, bir aşağı; uçlarda yok", () => {
    expect(moveTarget(rows, "d", -1)).toBe("c");
    expect(moveTarget(rows, "c", 1)).toBe("e");
    expect(moveTarget(rows, "d", 1)).toBe(null);
    expect(moveTarget(rows, "c", -1)).toBe(undefined);
    expect(moveTarget(rows, "e", 1)).toBe(undefined);
  });
});

describe("numaralı liste", () => {
  it("maddeler alt satırlarıyla; üstteki metin hepsine ekleniyor", () => {
    const text = [
      "Portal projesinde:",
      "",
      "1. Fatura ekranı",
      "   Kdv ayrı sütunda",
      "   1. alt madde",
      "2) Testler",
    ].join("\n");
    expect(splitItems(text)).toEqual([
      {
        title: "Fatura ekranı",
        text: "Portal projesinde:\n\nFatura ekranı\n   Kdv ayrı sütunda\n   1. alt madde",
      },
      { title: "Testler", text: "Portal projesinde:\n\nTestler" },
    ]);
  });

  it("tek madde, düz metin ve sürüm numarası bölünmüyor", () => {
    expect(splitItems("1. tek")).toEqual([]);
    expect(splitItems("fatura ekranını yap\nsonra test et")).toEqual([]);
    expect(splitItems("1.2 sürümüne geç\n2.0 kalsın")).toEqual([]);
  });

  it("Windows satır sonu", () => {
    expect(splitItems("1. a\r\n2. b").map(({ title }) => title)).toEqual(["a", "b"]);
  });
});

it("not ayara göre; ayar kapalıysa commit cümlesi yok", () => {
  expect(defaultNote(true)).toMatch(/sormadan sürdür.*commit, push ve PR yapma\.$/);
  expect(defaultNote(false)).not.toContain("commit");
});

it("listede olmayan değer sırasına konuyor, sınırsız sonda", () => {
  expect(withCurrent([30, 60, 120, 0], 60)).toEqual([30, 60, 120, 0]);
  expect(withCurrent([30, 60, 120, 0], 90)).toEqual([30, 60, 90, 120, 0]);
  expect(withCurrent([30, 60, 0], 500)).toEqual([30, 60, 500, 0]);
});

describe("kurulum adımları", () => {
  const ready: JobSetup = {
    installed: true,
    recent: true,
    version: "2.1.358",
    login: true,
    disabled: false,
    trusted: true,
  };
  const left = (patch: Partial<JobSetup>) =>
    setupSteps({ ...ready, ...patch }, "powershell").filter((step) => !step.done);

  it("eksik olan her şey kendi komutuyla", () => {
    expect(left({})).toEqual([]);
    expect(left({ installed: false, login: false, trusted: false }).map((s) => s.command)).toEqual([
      "irm https://claude.ai/install.ps1 | iex",
      "claude auth login",
      "claude",
    ]);
    // Eski sürüm yeniden kurulmuyor, güncelleniyor.
    expect(left({ recent: false }).map((s) => s.command)).toEqual(["claude update"]);
    expect(left({ disabled: true }).map((s) => s.command)).toEqual([null]);
  });

  it("kurulum komutu kabuğa göre", () => {
    const install = (shell: "powershell" | "cmd" | "unix") => setupSteps(ready, shell)[0].command;
    // `irm … | iex` cmd'de ve Git Bash'te çalışmıyor.
    expect(install("cmd")).toMatch(/^powershell\.exe .*"irm .*"$/);
    expect(install("unix")).toMatch(/^curl /);
  });

  it("'Hazır değil' işin eksiği; klasör yoksa yazılacak komut yok", () => {
    expect(missingStep({ code: "login", text: "" }, "unix")?.command).toBe("claude auth login");
    // Claude'un sorusunda hazır seçili satır "No, exit": düz Enter tanıtmıyor.
    expect(missingStep({ code: "trust", text: "" }, "unix")).toMatchObject({
      command: "claude",
      hint: "jobs.stepTrustHint",
    });
    expect(missingStep({ code: "folder", text: "" }, "unix")).toBe(null);
    expect(missingStep(null, "unix")).toBe(null);
  });
});

describe("bildirim", () => {
  const notice = (patch: Partial<JobNotice>): JobNotice => ({
    kind: "question",
    jobId: "a",
    title: "Fatura",
    groupId: "g1",
    projectPath: "C:\\is\\web",
    problem: null,
    text: "",
    ...patch,
  });
  const groups = [group("g1", "Portal")];

  it("başlıkta iş, satırlarda sorusu ve projesi", () => {
    expect(noticeText(notice({ text: "KDV kaç?" }), groups)).toEqual({
      title: "“Fatura” soru sordu",
      lines: ["KDV kaç?", "Portal"],
    });
    expect(noticeText(notice({ groupId: null }), groups).lines).toEqual(["web"]);
  });

  it("takılan iş sebebini yazıyor", () => {
    const { title, lines } = noticeText(
      notice({ kind: "stuck", problem: { code: "timeLimit", text: "" } }),
      groups,
    );
    expect([title, ...lines]).toEqual(["“Fatura” takıldı", "Süre sınırına ulaştı.", "Portal"]);
  });

  it("proje bitince proje başlıkta, son iş satırda", () => {
    expect(noticeText(notice({ kind: "allDone", text: "Eklendi." }), groups)).toEqual({
      title: "Portal: bütün işler bitti",
      lines: ["Eklendi.", "Fatura"],
    });
  });
});
