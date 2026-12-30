import type { AgentTool } from "../types";
import { AGENT_TOOLS, commandAgent, resumeCommand } from "./agents";
import { commandPrograms, programIndex, programName, RUNNERS } from "./labels";
import { quoteForShell, type ShellFamily } from "./shellQuote";

/**
 * Güncellemeden önce sekmede açık olan aracı, yeniden açılışta geri açan komut.
 *
 * İSTEK: "güncelle geliyor, ben claude session'larımı kapatmak istemiyorum; o
 * yüzden güncelleme yaptırınca ilgili session'ı geri açmasını sağlamak
 * gerekiyor."
 *
 * Kimlik tek başına yetmiyor. `claude --resume <kimlik>` konuşmayı, modeli ve
 * adı getiriyor; `--dangerously-skip-permissions`ı, ek klasörleri ve MCP
 * dosyalarını getirmiyor. İzin sormadan çalışan bir session her adımda soran
 * bir session olarak geri gelirdi. Seçenekler bu yüzden yeniden veriliyor.
 *
 * Üç kural:
 *
 *  - Yalnızca bilinen seçenekler. İstem HİÇBİR ZAMAN: `--resume` ile verilen
 *    metin yeni bir istem olarak gönderiliyor, iş ikinci kez yapılırdı.
 *  - Komut kullanıcının yazdığı programla başlıyor (`npx …`, `claude-dev`).
 *    Bir başlatıcı ancak yazılan seçenekleri Claude'a geçirdiği GÖRÜLDÜYSE:
 *    geçirmeyen betik `--resume`u yutup boş bir session açardı.
 *  - Kalan her durumda aracın kendi komutu, sürecin gerçek argümanlarıyla.
 *
 * Seçenekleri yalnızca Claude'un tanınıyor; öteki araçlar kendi sürdürme
 * komutuyla açılıyor.
 */
export interface OpenAgent {
  tool: AgentTool;
  sessionId: string;
  /** Konuşması diskte. Hiç istem verilmemiş Claude sürdürülemiyor, baştan açılıyor. */
  saved: boolean;
  /** Sekmede süren komut satırı, yazıldığı hâliyle; bilinmiyorsa null. */
  typed: string | null;
  /** Aracın gerçek argümanları; okunamadıysa boş. */
  args: readonly string[];
  /** Aracın açıldığı klasör, sekmeninkinden başkaysa (`cd proje && claude`). */
  folder: string | null;
}

/** Seçeneğin değeri: yok, bir, varsa bir, bir ya da daha çok. */
type Takes = "none" | "one" | "maybe" | "many";

function options(takes: Takes, names: string): Record<string, Takes> {
  return Object.fromEntries(names.split(" ").map((name) => [name, takes]));
}

/** Session'la geri gelmeyenler (`claude --help`, 2.1.358). */
const GIVEN: Record<string, Takes> = {
  ...options(
    "none",
    "--allow-dangerously-skip-permissions --dangerously-skip-permissions --ax-screen-reader " +
      "--bare --brief --chrome --no-chrome --disable-slash-commands " +
      "--exclude-dynamic-system-prompt-sections --ide --restricted --safe-mode " +
      "--strict-mcp-config --verbose",
  ),
  ...options(
    "one",
    "--agents --append-system-prompt --append-system-prompt-file --autocompact --debug-file " +
      "--effort --fallback-model --plugin-dir --plugin-url --remote-control-session-name-prefix " +
      "--setting-sources --settings --system-prompt --system-prompt-file " +
      "--system-prompt-snapshot --teammate-mode",
  ),
  ...options("maybe", "--debug -d --prompt-suggestions --rc --remote-control"),
  ...options(
    "many",
    "--add-dir --allowed-tools --allowedTools --betas --channels --disallowed-tools " +
      "--disallowedTools --mcp-config --tools",
  ),
};

/**
 * Session'ın kendi hatırladıkları. Yeniden verilseler açılıştaki değere
 * dönülürdü: `/model` ya da `/rename` ile sonradan değiştirilen kaybolurdu.
 * Sürdürülecek konuşma yoksa yine veriliyorlar.
 */
const REMEMBERED = options("one", "--agent --model --name -n --permission-mode");

/** Hangi session'ın açılacağını seçenler: yerlerine `--resume <kimlik>` geçiyor. */
const PICKS: Record<string, Takes> = {
  ...options("none", "--continue -c --fork-session"),
  ...options("one", "--session-id"),
  ...options("maybe", "--from-pr --resume -r --teleport --worktree -w"),
};

interface Word {
  /** Kabuğa yazılacak hâli, tırnaklarıyla; güvenle yazılamıyorsa boş. */
  raw: string;
  value: string;
}

export function reopenCommand(agent: OpenAgent, family: ShellFamily): string | null {
  const resume = resumeCommand({ tool: agent.tool, id: agent.sessionId });
  if (!resume) return null;
  if (agent.tool !== "claude") {
    // `codex exec …`, `gemini -p …` tek seferlik: geri açılacak ekran yok.
    const { command } = AGENT_TOOLS[agent.tool];
    const named = commandPrograms(agent.typed ?? "").some(({ name }) => name === command);
    return named && !commandAgent(agent.typed) ? null : inFolder(agent.folder, resume, family);
  }

  const real = agent.args.map((value) => fromProcess(value, family));
  const start = typedStart(agent, family);
  const { keep, prompt, once } = readOptions(start?.words ?? real, agent.saved);
  // `claude -p` de tek seferlik. Konuşması olmadığı hâlde düz bir sözcük alan
  // ise bir alt komut (`claude remote-control`).
  if (once || readOptions(real, true).once || (!agent.saved && prompt)) return null;

  const command = [
    start?.program ?? AGENT_TOOLS.claude.command,
    ...(agent.saved ? ["--resume", agent.sessionId] : []),
    ...keep,
  ].join(" ");
  return inFolder(start?.ownFolder ? null : agent.folder, command, family);
}

/** Yazılan satırda Claude'u başlatan kısım; ona güvenilemiyorsa null. */
function typedStart(
  agent: OpenAgent,
  family: ShellFamily,
): { program: string; words: Word[]; ownFolder: boolean } | null {
  const parts = splitLine(agent.typed ?? "", family).map((words) => {
    const raws = words.map((word) => word.raw);
    const at = programIndex(raws);
    return { words, raws, at, name: at < raws.length ? programName(raws[at]) : "" };
  });
  const cut = (words: Word[], at: number) => ({
    program: call(words.slice(0, at + 1), at, family),
    words: words.slice(at + 1),
  });

  const { command, utilities } = AGENT_TOOLS.claude;
  for (const { words, raws, at, name } of parts) {
    const runner = RUNNERS.has(name);
    const last = runner ? raws.findIndex((raw, i) => i > at && !raw.startsWith("-")) : at;
    const claude = runner
      ? commandAgent(raws.slice(0, last + 1).join(" "))?.tool === "claude"
      : name === command;
    if (claude && !utilities.includes(raws[last + 1])) return { ...cut(words, last), ownFolder: false };
  }

  const args = new Set(agent.args);
  for (const { words, at } of parts) {
    const given = words.slice(at + 1).map((word) => word.value);
    const forwards = given.some((v) => v.startsWith("-")) && given.every((v) => args.has(v));
    if (!forwards) continue;
    // Kendisi istem ya da session seçimi ekleyen başlatıcı onu bir daha eklerdi.
    const added = agent.args.filter((value) => !given.includes(value));
    const own = readOptions(added.map((value) => ({ raw: value, value })), true);
    if (own.prompt || own.picks) return null;
    // Klasörüne kendisi gidiyor; `./baslat.sh` başka klasörde bulunamazdı.
    return { ...cut(words, at), ownFolder: parts.length === 1 };
  }
  return null;
}

/** Seçenekler, Claude'un okuduğu gibi: hiçbirine ait olmayan sözcük istem. */
function readOptions(words: readonly Word[], saved: boolean) {
  const keep: string[] = [];
  let prompt = false;
  let picks = false;
  let once = false;
  const isOption = (word: Word | undefined) => !!word && /^-./.test(word.value);
  let i = 0;
  while (i < words.length) {
    const { value } = words[i];
    if (!isOption(words[i]) || value === "--") {
      prompt = true;
      if (value === "--") break;
      i += 1;
      continue;
    }
    const name = value.startsWith("--") ? value.split("=", 1)[0] : value;
    const takes = GIVEN[name] ?? REMEMBERED[name] ?? PICKS[name];
    let end = i + 1;
    if (name === value) {
      if (takes === "one" || takes === "many") end += 1;
      if (takes === "maybe" && words[end] && !isOption(words[end])) end += 1;
      while (takes === "many" && words[end] && !isOption(words[end])) end += 1;
    }
    const all = words.slice(i, end);
    i = end;

    once ||= name === "-p" || name === "--print";
    picks ||= name in PICKS;
    // İzin sormayan kip session'la geri gelmiyor (Claude Code'un kendi kuralı).
    const bypass = name === "--permission-mode" && /(^|=)bypassPermissions$/.test(all.at(-1)!.value);
    const wanted = name in GIVEN || (name in REMEMBERED && (!saved || bypass));
    // Değeri kaybolmuş seçenek (sondaki boş argüman) aracı hiç açtırmazdı.
    const whole = name !== value || all.length > 1 || takes === "none" || takes === "maybe";
    if (wanted && whole && all.every(({ raw }) => raw)) keep.push(...all.map(({ raw }) => raw));
  }
  return { keep, prompt, picks, once };
}

/**
 * Sürecin argümanı. Satır sonu düz yazılsa komutu yarıda çalıştırırdı: POSIX
 * kabuğunda `$'…'` içinde, Windows'ta yazılmıyor. Orada `"` ve boşluklu yolun
 * sonundaki `\` programa geçerken bozuluyor, `%` cmd'de genişliyor.
 */
function fromProcess(value: string, family: ShellFamily): Word {
  const control = /[\u0000-\u001f\u007f]/.test(value);
  if (family === "posix") return { raw: control ? ansiQuote(value) : quoteForShell(value, family), value };
  const lossy = control || /["%]|\s.*\\$/.test(value);
  return { raw: lossy ? "" : quoteForShell(value, family), value };
}

/** bash ve zsh'in kaçışlı tırnağı; `!` da kaçıyor, geçmiş genişletmesin. */
function ansiQuote(value: string): string {
  const escape = (ch: string) =>
    ch === "\n" ? "\\n" : `\\x${ch.charCodeAt(0).toString(16).padStart(2, "0")}`;
  return `$'${value.replace(/[\u0000-\u001f\u007f\\'!]/g, escape)}'`;
}

/** Tırnaklı yol PowerShell'de `&` olmadan çalışmıyor, metin sayılıyor. */
function call(words: Word[], at: number, family: ShellFamily): string {
  const text = words.map(({ raw }) => raw).join(" ");
  return family === "powershell" && /^["']/.test(words[at].raw) ? `& ${text}` : text;
}

function inFolder(folder: string | null, command: string, family: ShellFamily): string {
  if (!folder) return command;
  const dir = quoteForShell(folder, family);
  // Windows PowerShell 5.1 `&&` tanımıyor.
  if (family === "powershell") return `cd ${dir}; ${command}`;
  return `cd ${family === "cmd" ? "/d " : ""}${dir} && ${command}`;
}

const ESCAPE: Record<ShellFamily, string> = { posix: "\\", powershell: "`", cmd: "^" };

/**
 * Satırı zincirin halkalarına, halkaları sözcüklere ayırır. `labels.ts`teki
 * ayırma tırnağa bakmıyor (orada bedeli yanlış bir simge); burada çıkan metin
 * çalıştırılıyor. Kapanmayan tırnakta ve çok satırlı komutta boş.
 */
function splitLine(line: string, family: ShellFamily): Word[][] {
  if (/[\r\n]/.test(line)) return [];
  const parts: Word[][] = [[]];
  let raw = "";
  let value = "";
  let quote = "";
  const endWord = () => {
    if (raw) parts.at(-1)!.push({ raw, value });
    raw = value = "";
  };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const escaped = ch === ESCAPE[family] && quote !== "'" && i + 1 < line.length;
    if (escaped) {
      i += 1;
      raw += ch + line[i];
      value += line[i];
    } else if (quote) {
      raw += ch;
      if (ch === quote) quote = "";
      else value += ch;
    } else if (ch === '"' || (ch === "'" && family !== "cmd")) {
      raw += ch;
      quote = ch;
    } else if (/\s/.test(ch)) {
      endWord();
    } else if (ch === "|" || ch === "&" || (ch === ";" && family !== "cmd")) {
      endWord();
      parts.push([]);
    } else {
      raw += ch;
      value += ch;
    }
  }
  if (quote) return [];
  endWord();
  return parts.filter((part) => part.length > 0);
}
