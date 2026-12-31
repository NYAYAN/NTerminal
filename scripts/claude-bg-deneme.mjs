#!/usr/bin/env node
// Claude Code'un arka plan sessionlarini (`claude --bg`) token harcamadan dener.
//
// NEDEN: Isler sayfasi (`src-tauri/src/claude_bg.rs`) belgede yazmayan
// davranislara da dayaniyor (durdurulan session'a ne zaman ayni sohbette devam
// edilebildigi, iznin ve planin nasil gorundugu, sinirin saati). Arka plan
// sessionlari Claude Code'da "arastirma onizlemesi": yeni bir surumde bunlar
// degisirse isler sessizce yanlis yurur. Betik hangisinin degistigini soyluyor.
//
// Gercek `claude` calisiyor ama hesap, ayar klasoru ve ev klasoru bos ve
// gecici; yanitlari bu dosyadaki sahte sunucu (127.0.0.1) veriyor. Sizin
// hesabiniza, sohbetlerinize ve sinirlariniza dokunmuyor. Yaklasik bir dakika.
//
// Kullanim:
//   node scripts/claude-bg-deneme.mjs [claude'un yolu] [--sakla]
// Yol verilmezse PATH'teki `claude`. `--sakla`: gecici klasor silinmiyor
// (`claude_bg_tests.rs`e yeni ornek almak icin). Fark varsa cikis kodu 1.

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const windows = process.platform === "win32";
const wanted = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
const keep = process.argv.includes("--sakla");
const claude = wanted ?? onPath("claude");
if (!claude) {
  console.error("claude bulunamadi; yolunu arguman olarak verin.");
  process.exit(2);
}

function onPath(name) {
  const names = windows ? [`${name}.exe`, `${name}.cmd`] : [name];
  return (process.env.PATH ?? "")
    .split(path.delimiter)
    .flatMap((dir) => names.map((file) => path.join(dir, file)))
    .find((file) => path.isAbsolute(file) && fs.existsSync(file));
}

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "nterminal-claude-bg-")));
const config = path.join(root, "ayar");
const home = path.join(root, "ev");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ------------------------------------------------------------- sahte sunucu

const LIMIT_RESET = Math.floor(Date.now() / 1000) + 3600;

/** Is metnindeki etikete gore Claude'un ne diyecegi. */
function answer(tag, body, answered) {
  const say = (text) => ({ blocks: [{ type: "text", text }], stop: "end_turn" });
  const use = (name, input) => ({
    blocks: [{ type: "tool_use", id: `toolu_${Date.now()}${Math.random().toString(36).slice(2)}`, name, input }],
    stop: "tool_use",
  });
  const question = {
    question: "Hangisi kullanılsın?",
    header: "Seçim",
    multiSelect: false,
    options: [
      { label: "Yeni", description: "Yalnızca yenisi" },
      { label: "İkisi", description: "Eskisi de kalsın" },
    ],
  };
  switch (tag) {
    case "SORU":
      return say("Eski sağlayıcı da desteklensin mi?");
    case "SECENEK":
      return answered ? say("Bitti.") : use("AskUserQuestion", { questions: [question] });
    case "IZIN":
      return answered ? say("Bitti.") : use("Bash", { command: "npm install zod", description: "Paketi kur" });
    case "PLAN": {
      // Planin yazilacagi dosyayi Claude Code istekte soyluyor.
      const file = /plans[\\/]+([\w.-]+\.md)/.exec(JSON.stringify(body.messages))?.[1];
      return answered || !file
        ? use("ExitPlanMode", {})
        : use("Write", { file_path: path.join(config, "plans", file), content: "# Plan\n1. Tabloyu ekle\n" });
    }
    case "YAZ":
      return answered
        ? say("Bitti.")
        : use("Write", { file_path: path.join(root, "yaz", "yeni.txt"), content: "merhaba\n" });
    default:
      return say("Bitti, 3 test geçti.");
  }
}

const textOf = ({ content }) =>
  typeof content === "string" ? content : (content ?? []).map((block) => block.text ?? "").join("\n");

const server = http.createServer(async (req, res) => {
  let raw = "";
  for await (const part of req) raw += part;
  const json = (code, value, headers = {}) => {
    res.writeHead(code, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(value));
  };
  const refuse = (code, type, message, headers) => json(code, { type: "error", error: { type, message } }, headers);
  if (!req.url.startsWith("/v1/messages")) return json(404, {});
  if (req.url.includes("count_tokens")) return json(200, { input_tokens: 100 });
  const body = JSON.parse(raw || "{}");
  const users = (body.messages ?? []).filter(({ role }) => role === "user");
  const system = Array.isArray(body.system) ? body.system.map(({ text }) => text).join("\n") : (body.system ?? "");
  const tag = [...users.map(textOf).join("\n").matchAll(/DENE-([A-Z]+)/g)].at(-1)?.[1];
  const last = users.at(-1)?.content;
  const answered = Array.isArray(last) && last.some(({ type }) => type === "tool_result");

  let reply = { blocks: [{ type: "text", text: "Tamam." }], stop: "end_turn" };
  if (body.tools?.length > 0) {
    if (tag === "HATA") return refuse(400, "invalid_request_error", "deneme hatasi");
    if (tag === "SINIR") {
      return refuse(429, "rate_limit_error", "This request would exceed your account's rate limit.", {
        "anthropic-ratelimit-unified-status": "rejected",
        "anthropic-ratelimit-unified-reset": String(LIMIT_RESET),
        "anthropic-ratelimit-unified-representative-claim": "five_hour",
        "x-should-retry": "false",
      });
    }
    reply = answer(tag, body, answered);
  } else if (/blocked/.test(system) && /working/.test(system)) {
    // Isin bitip bitmedigine Claude Code kucuk bir istekle karar veriyor;
    // burada karari metnin sonundaki soru isareti veriyor.
    const asks = /\?\s*$/.test(textOf(users.at(-1) ?? {}).trim());
    const state = asks
      ? { state: "blocked", detail: "karar bekliyor", tempo: "blocked", needs: "bir yanıt", output: {} }
      : { state: "done", detail: "bitti", tempo: "idle", output: { result: "bitti" } };
    reply = { blocks: [{ type: "text", text: JSON.stringify(state) }], stop: "end_turn" };
  }

  const usage = { input_tokens: 100, output_tokens: 80 };
  const message = {
    id: `msg_${Date.now()}${Math.random().toString(36).slice(2)}`,
    type: "message",
    role: "assistant",
    model: body.model,
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage,
  };
  if (!body.stream) return json(200, { ...message, content: reply.blocks, stop_reason: reply.stop });
  res.writeHead(200, { "content-type": "text/event-stream" });
  const event = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  event("message_start", { message });
  reply.blocks.forEach((block, index) => {
    const text = block.type === "text";
    event("content_block_start", { index, content_block: text ? { type: "text", text: "" } : { ...block, input: {} } });
    event("content_block_delta", {
      index,
      delta: text
        ? { type: "text_delta", text: block.text }
        : { type: "input_json_delta", partial_json: JSON.stringify(block.input) },
    });
    event("content_block_stop", { index });
  });
  event("message_delta", { delta: { stop_reason: reply.stop, stop_sequence: null }, usage: { output_tokens: 80 } });
  event("message_stop", {});
  res.end();
});

// ------------------------------------------------------------------- claude

/** Yalnizca gereken degiskenler: bu kabuktaki hesap ve oturum denemeye karismasin. */
function cleanEnv() {
  const kept = [
    "PATH", "SHELL", "LANG", "SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "OS",
    "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "ProgramFiles", "ProgramData",
  ];
  const tmp = path.join(home, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  return {
    ...Object.fromEntries(kept.flatMap((key) => (process.env[key] ? [[key, process.env[key]]] : []))),
    HOME: home, USERPROFILE: home, TEMP: tmp, TMP: tmp, TMPDIR: tmp,
    APPDATA: path.join(home, "AppData", "Roaming"), LOCALAPPDATA: path.join(home, "AppData", "Local"),
    CLAUDE_CONFIG_DIR: config,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1",
  };
}

const env = cleanEnv();

function call(args, { cwd = home, input = "" } = {}) {
  return new Promise((done) => {
    const child = spawn(claude, args, { cwd, env, windowsHide: true, shell: claude.endsWith(".cmd") });
    let out = "";
    let err = "";
    child.stdout.on("data", (part) => (out += part));
    child.stderr.on("data", (part) => (err += part));
    const timer = setTimeout(() => child.kill(), 40_000);
    child.on("error", (error) => done({ code: -1, out, err: String(error) }));
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code, out, err });
    });
    child.stdin.end(input);
  });
}

const list = async () => JSON.parse((await call(["agents", "--json", "--all"])).out);
const startedId = ({ out }) => /backgrounded\W+([0-9a-f]{8})\b/.exec(out)?.[1];

async function until(id, ready, ms = 25_000) {
  const end = Date.now() + ms;
  let agent;
  while (Date.now() < end) {
    agent = (await list()).find((one) => one.id === id);
    if (agent && ready(agent)) break;
    await sleep(400);
  }
  return agent;
}

const alive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

const onRoster = (id) => {
  try {
    const roster = JSON.parse(fs.readFileSync(path.join(config, "daemon", "roster.json"), "utf8"));
    return !!roster.workers?.[id];
  } catch {
    return false;
  }
};

/** `claude_bg.rs`deki `stop_and_wait`. */
async function stopAndWait({ id, pid }) {
  await call(["stop", id]);
  const end = Date.now() + 15_000;
  while (Date.now() < end && ((pid && alive(pid)) || onRoster(id))) await sleep(50);
}

/** Session'in kaydi, satir satir. */
function talk(session) {
  const projects = path.join(config, "projects");
  const file = fs
    .readdirSync(projects)
    .map((dir) => path.join(projects, dir, `${session}.jsonl`))
    .find((one) => fs.existsSync(one));
  const lines = file ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
  return lines.map((line) => JSON.parse(line));
}

/** Her is kendi klasorunde: ayni anda calissinlar. */
function folder(name, trusted = true) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: dir, stdio: "ignore" });
  if (trusted) trustedFolders.push(dir);
  return dir;
}

const trustedFolders = [];
const settings = path.join(root, "is-ayari.json");
/** `job_settings` ile ayni. */
const JOB_SETTINGS = {
  env: { CLAUDE_CODE_DISABLE_BG_EXIT_HANDOFF: "1" },
  worktree: { bgIsolation: "none" },
};

// ---------------------------------------------------------------- denetimler

let different = 0;

function check(name, ok, seen) {
  if (!ok) different += 1;
  console.log(`${ok ? "tamam " : "FARKLI"} ${name}${ok ? "" : `\n         gorulen: ${JSON.stringify(seen)?.slice(0, 600)}`}`);
}

const calls = (rows, name) =>
  rows
    .flatMap(({ message }) => (Array.isArray(message?.content) ? message.content : []))
    .find((block) => block.type === "tool_use" && block.name === name);
const apiError = (rows) => rows.find(({ isApiErrorMessage }) => isApiErrorMessage);

/** Is baslatir; metin standart giristen. */
async function start(name, tag, flags = []) {
  const args = ["--bg", `--name=N-Terminal: ${name}`, ...flags, "--settings", settings];
  return call(args, { cwd: path.join(root, name), input: `DENE-${tag} "tırnaklı", çok\nsatırlı iş` });
}

async function run() {
  const version = await call(["--version"]);
  check("surum yaziyor", /\d+\.\d+\.\d+/.test(version.out), version);
  console.log(`       ${version.out.trim()}`);
  const auth = await call(["auth", "status"]);
  check("oturum durumu JSON", JSON.parse(auth.out).loggedIn === true, auth);

  const untrusted = await start("tanitilmamis", "BITTI");
  check(
    "tanitilmamis klasoru reddediyor",
    untrusted.code !== 0 && /not trusted/i.test(untrusted.err + untrusted.out),
    untrusted,
  );
  const unknown = await call(["stop", "00000000"]);
  check("olmayan isi soyluyor", /No session matching/.test(unknown.err + unknown.out), unknown);

  // Hepsi ayni anda; hizmeti ilk gelen baslatiyor.
  await Promise.all([states(), finished(), ownTree()]);
}

/** Her durum bir kez. */
async function states() {
  const seen = async (name, tag, ready, flags) => {
    const id = startedId(await start(name, tag, flags));
    const agent = id && (await until(id, ready));
    return { agent, rows: agent ? talk(agent.sessionId) : [] };
  };
  const waits = ({ status, waitingFor }) => status === "waiting" && !!waitingFor;
  await Promise.all([
    seen("soru", "SORU", ({ state }) => state === "blocked").then(({ agent, rows }) => {
      check("duz soru: blocked", agent?.state === "blocked" && !agent.waitingFor, agent);
      const asked = rows.find(({ type, message }) => type === "user" && textOf(message).includes("DENE-SORU"));
      check("is metni kayitta harfi harfine", textOf(asked?.message ?? {}).includes('"tırnaklı", çok\nsatırlı iş'), asked);
    }),
    seen("secenek", "SECENEK", waits).then(({ agent, rows }) => {
      check("secenekli soru: input needed", agent?.waitingFor === "input needed", agent);
      check("sorunun secenekleri kayitta", calls(rows, "AskUserQuestion")?.input.questions?.[0].options.length === 2, rows.at(-1));
    }),
    seen("izin", "IZIN", waits, ["--permission-mode", "manual"]).then(({ agent, rows }) => {
      check("izin: permission prompt", agent?.waitingFor === "permission prompt", agent);
      check("istenen komut kayitta", calls(rows, "Bash")?.input.command === "npm install zod", rows.at(-1));
    }),
    seen("plan", "PLAN", waits, ["--permission-mode", "plan"]).then(({ agent, rows }) => {
      check("plan: permission prompt", agent?.waitingFor === "permission prompt", agent);
      check("planin metni kayitta", /Tabloyu ekle/.test(calls(rows, "ExitPlanMode")?.input.plan ?? ""), rows.at(-1));
    }),
    seen("hata", "HATA", ({ state }) => state === "failed").then(({ agent, rows }) => {
      check("hata: failed", agent?.state === "failed", agent);
      check("hata kayitta isaretli", !!apiError(rows), rows.at(-1));
    }),
    seen("sinir", "SINIR", ({ state }) => state === "blocked").then(({ agent, rows }) => {
      const row = apiError(rows);
      check("kullanim siniri: rate_limit", agent?.state === "blocked" && row?.error === "rate_limit", { agent, row });
      check("sinirin saati sayi olarak", row?.quotaLimits?.resetsAt === LIMIT_RESET, row);
    }),
    seen("yaz", "YAZ", ({ state }) => state === "done", ["--permission-mode", "acceptEdits"]).then(({ agent }) => {
      check("projenin kendisine yaziyor", fs.existsSync(path.join(root, "yaz", "yeni.txt")), agent);
    }),
  ]);
}

/** Biten isin session'i: ayni sohbette suruyor mu. */
async function finished() {
  const first = await start("biten", "BITTI");
  const id = startedId(first);
  check("baslayan isin kimligi ilk satirda", !!id, first);
  const agent = await until(id, ({ state, pid }) => state === "done" && pid);
  check("biten is: done", agent?.state === "done", agent);
  check("verilen ad listede", agent?.name === "N-Terminal: biten", agent);
  const record = JSON.parse(fs.readFileSync(path.join(config, "sessions", `${agent.pid}.json`), "utf8"));
  check("surec kaydi: bg ve durumu", record.kind === "bg" && record.sessionId === agent.sessionId && !!record.status, record);

  await stopAndWait(agent);
  check("durunca hizmetin kadrosundan dusuyor", !onRoster(id), id);
  const cwd = path.join(root, "biten");
  const same = await call(["--resume", agent.sessionId, "--bg"], { cwd, input: "DENE-BITTI ikinci" });
  check("durdurulan is ayni session'da suruyor", startedId(same) === id, same);
  const again = await until(id, ({ state, pid }) => state === "done" && pid);

  await stopAndWait(again);
  const removed = await call(["rm", id]);
  check("listeden cikiyor, sohbeti kaliyor", removed.code === 0 && talk(agent.sessionId).length > 0, removed);
  const flags = ["--permission-mode", "acceptEdits", "--append-system-prompt=not", "--settings", settings];
  const next = await call(["--resume", agent.sessionId, "--bg", ...flags], { cwd, input: "DENE-BITTI ucuncu" });
  check("cikarilan session yeni seceneklerle suruyor", startedId(next) === id, next);
  await until(startedId(next), ({ state }) => state === "done");
  const texts = JSON.stringify(talk(agent.sessionId));
  check("uc is de ayni sohbette", ["ikinci", "ucuncu"].every((word) => texts.includes(word)), texts.length);
}

/**
 * Claude'un kendi calisma agacini actigi session. `claude rm` o agaci da siliyor;
 * `claude_bg.rs` bu iki isarete bakip listede birakiyor.
 */
async function ownTree() {
  const id = startedId(await start("agac", "BITTI", ["--worktree", "deneme"]));
  const agent = await until(id, ({ state }) => state === "done");
  const mark = talk(agent.sessionId).findLast(({ type }) => type === "worktree-state");
  check("kendi calisma agaci kayitta", !!mark?.worktreeSession, mark ?? agent);
  const stopped = await call(["stop", id]);
  check("durunca agaci soyluyor", /worktree kept at/.test(stopped.out), stopped);
}

async function cleanUp() {
  const live = await list().catch(() => []);
  await Promise.all(live.filter(({ pid }) => pid).map(stopAndWait));
  await call(["daemon", "stop", "--any"]);
  server.close();
  server.closeAllConnections();
  if (keep) return console.log(`\nklasor: ${root}`);
  // Kapanan surecler dosyalarini bir an daha tutabiliyor.
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}

await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
fs.mkdirSync(config, { recursive: true });
for (const name of ["soru", "secenek", "izin", "plan", "hata", "sinir", "yaz", "biten", "agac"]) folder(name);
// Calisma agaci bir commit istiyor.
const author = ["-c", "user.name=deneme", "-c", "user.email=deneme@example.invalid"];
execFileSync("git", [...author, "commit", "-q", "--allow-empty", "-m", "ilk"], { cwd: path.join(root, "agac"), stdio: "ignore" });
folder("tanitilmamis", false);
fs.writeFileSync(settings, JSON.stringify(JOB_SETTINGS));
const base = `http://127.0.0.1:${server.address().port}`;
fs.writeFileSync(path.join(config, "settings.json"), JSON.stringify({ env: { ANTHROPIC_BASE_URL: base } }));
// Uydurma bir abonelik: sinirin sifirlanma ani yalnizca abonelikte yaziliyor.
const account = {
  accessToken: "deneme",
  refreshToken: "deneme",
  expiresAt: Date.now() + 8 * 3_600_000,
  scopes: ["user:inference", "user:profile"],
  subscriptionType: "max",
};
fs.writeFileSync(path.join(config, ".credentials.json"), JSON.stringify({ claudeAiOauth: account }));
const projects = Object.fromEntries(
  trustedFolders.flatMap((dir) => [dir, dir.replaceAll("\\", "/")].map((key) => [key, { hasTrustDialogAccepted: true }])),
);
fs.writeFileSync(path.join(config, ".claude.json"), JSON.stringify({ hasCompletedOnboarding: true, projects }));

try {
  await run();
} catch (error) {
  different += 1;
  console.error(error);
} finally {
  await cleanUp();
}
console.log(different === 0 ? "\nHepsi beklendigi gibi." : `\n${different} denetim farkli: claude_bg.rs'e bakin.`);
process.exit(different === 0 ? 0 : 1);
