import type { AgentSession, AgentTool } from "../types";
import { commandPrograms, RUNNERS, type SegmentProgram } from "./labels";

/**
 * AI komut satırı araçları: tanıma ve sürdürme.
 *
 * İSTEK: "bir sekmede claude açarsam o zaman bunlar gözükmeli, gemini
 * kullanırsam gemini, codex ise codex, bunları belirlemen önemli (grok vesaire
 * gibi şeyleri de düşün)."
 *
 * Yeni bir araç eklemek: buraya bir satır, Rust'ta `agents.rs`e okuyucusu.
 * Yalnızca kayıt biçimi doğrulanmış araçlar var; tahmine dayanan bir okuyucu
 * yanlış oturumu sürdürürdü.
 */
interface ToolSpec {
  name: string;
  /** Listede küçük rozet (Claude'un kendi resmi var). */
  badge: string;
  command: string;
  /** `npx <paket>` ile açılışta paket adı. */
  packages: string[];
  /** Oturum açmayan alt komutlar: `claude mcp list` araca geçmek değil. */
  utilities: string[];
  /** Tek seferlik çalıştıran bayraklar (`claude -p`): sürdürülecek ekran yok. */
  oneShot: string[];
  /** Kimliksiz sürdüren bayraklar. */
  continues: string[];
  resume: (id: string) => string;
  /**
   * Aracın içindeki `/resume` kimlik alıyor mu. Gemini ve Grok yazılanı yok
   * sayıp seçim ekranını açıyor (ikisinin de kaynağında `_args`).
   */
  slashResume: boolean;
}

export const AGENT_TOOLS: Record<AgentTool, ToolSpec> = {
  claude: {
    name: "Claude",
    badge: "CL",
    command: "claude",
    packages: ["@anthropic-ai/claude-code"],
    utilities: [
      "agents", "auth", "config", "daemon", "doctor", "install", "logs", "mcp", "plugin", "respawn",
      "rm", "setup-token", "stop", "update", "upgrade",
    ],
    // `--bg` işi arka plana veriyor ve hemen dönüyor.
    oneShot: ["-p", "--print", "--bg"],
    continues: ["-c", "--continue"],
    resume: (id) => `claude --resume ${id}`,
    slashResume: true,
  },
  codex: {
    name: "Codex",
    badge: "CX",
    command: "codex",
    packages: ["@openai/codex"],
    utilities: [
      "a", "app-server", "apply", "cloud", "completion", "debug", "e", "exec", "features", "login",
      "logout", "mcp", "mcp-server", "sandbox", "update",
    ],
    oneShot: [],
    continues: [],
    resume: (id) => `codex resume ${id}`,
    slashResume: true,
  },
  gemini: {
    name: "Gemini",
    badge: "GM",
    command: "gemini",
    packages: ["@google/gemini-cli"],
    utilities: ["extensions", "hooks", "mcp", "skills"],
    oneShot: ["-p", "--prompt"],
    continues: [],
    resume: (id) => `gemini --resume ${id}`,
    slashResume: false,
  },
  grok: {
    name: "Grok",
    badge: "GK",
    command: "grok",
    packages: [],
    utilities: [
      "agent", "completions", "dashboard", "export", "import", "inspect", "login", "logout", "mcp",
      "memory", "models", "plugin", "sessions", "setup", "update", "version", "worktree", "wrap",
    ],
    oneShot: ["-p"],
    continues: ["-c", "--continue"],
    resume: (id) => `grok --resume ${id}`,
    slashResume: false,
  },
  qwen: {
    name: "Qwen",
    badge: "QW",
    command: "qwen",
    packages: ["@qwen-code/qwen-code"],
    utilities: ["auth", "extensions", "hooks", "mcp"],
    oneShot: ["-p", "--prompt"],
    continues: ["-c", "--continue"],
    resume: (id) => `qwen --resume ${id}`,
    slashResume: true,
  },
};

export const AGENT_TOOL_IDS = Object.keys(AGENT_TOOLS) as AgentTool[];

export function isAgentTool(value: unknown): value is AgentTool {
  return typeof value === "string" && Object.hasOwn(AGENT_TOOLS, value);
}

/** Bir oturumun uygulama içindeki anahtarı: araç + kimlik. */
export type AgentKey = string;

export function agentKey(session: Pick<AgentSession, "tool" | "id">): AgentKey {
  return `${session.tool}:${session.id}`;
}

/**
 * Kimlik kabuğa yazılacak bir komuta giriyor: harf, rakam ve `._-` dışında
 * hiçbir şey. Rust da eliyor (`agents::valid_id`); burası ikinci kapı, çünkü
 * komutu kuran bu taraf.
 */
export function isSafeAgentId(id: string): boolean {
  return id.length <= 128 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id);
}

/** Oturumu sürdüren komut; kimlik güvenli değilse null. */
export function resumeCommand(session: Pick<AgentSession, "tool" | "id">): string | null {
  return isSafeAgentId(session.id) ? AGENT_TOOLS[session.tool].resume(session.id) : null;
}

/**
 * Kopyalanabilen sürdürme komutları; ilki satırdaki düğmenin.
 *
 * İSTEK: "kopyalamaya basınca /resume <kimlik> bu şekilde kopyalasın, ben ona
 * göre tek terminalde ilerlemek istiyorum." O metin çalışan aracın içine
 * yapıştırılıyor. `/resume`u kimlik almayan araçta yalnızca kabuk komutu var.
 */
export function copyCommands(session: Pick<AgentSession, "tool" | "id">): string[] {
  const shell = resumeCommand(session);
  if (!shell) return [];
  return AGENT_TOOLS[session.tool].slashResume ? [`/resume ${session.id}`, shell] : [shell];
}

/** Komut satırının açtığı araç. */
export interface AgentCommand {
  tool: AgentTool;
  /** Komutta açıkça yazılmış oturum (`claude --resume <uuid>`). */
  sessionId: string | null;
  /** Var olan bir oturumu sürdürüyor ama hangisi olduğu komutta yok. */
  resumes: boolean;
}

/**
 * Komut satırı bir AI aracını ETKİLEŞİMLİ açıyor mu; açıyorsa hangisini.
 *
 * Metin kabuk entegrasyonundan YAZILDIĞI hâliyle geliyor: takma ad (`alias
 * c=claude`) ve betikler burada görünmüyor, onları süreç yoklaması buluyor
 * (`agent_running`). Metin yine de ilk kaynak: yoklamayı beklemiyor ve
 * argümanları okunamayan Windows'ta tek kaynak.
 */
export function commandAgent(command: string | null | undefined): AgentCommand | null {
  if (!command) return null;
  for (const program of commandPrograms(command)) {
    const found = programAgent(program);
    if (found) return found;
  }
  return null;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function programAgent(program: SegmentProgram): AgentCommand | null {
  let { args } = program;
  let tool = AGENT_TOOL_IDS.find((id) => AGENT_TOOLS[id].command === program.name);
  if (!tool && RUNNERS.has(program.name)) {
    const at = args.findIndex((word) => !word.startsWith("-"));
    const pkg = args[at]?.replace(/(.)@[^/@]*$/, "$1");
    tool = AGENT_TOOL_IDS.find((id) => AGENT_TOOLS[id].packages.includes(pkg));
    args = args.slice(at + 1);
  }
  if (!tool) return null;

  const spec = AGENT_TOOLS[tool];
  // Sözcükler tırnaklarıyla: `claude "mcp nedir"` bir istem, alt komut değil.
  if (spec.utilities.includes(args[0]) || args.some((word) => spec.oneShot.includes(word))) {
    return null;
  }

  // Çatal: sürdürülen oturum değil ondan kopan YENİ bir oturum açılıyor.
  const forks = args.includes(tool === "codex" ? "fork" : "--fork-session");
  let sessionId: string | null = null;
  let resumes = args.some((word) => spec.continues.includes(word));
  args.forEach((word, i) => {
    const [flag, inline] = word.split("=", 2);
    const value = (inline ?? args[i + 1] ?? "").replace(/^["']|["']$/g, "");
    const resume = tool === "codex" ? word === "resume" : flag === "--resume" || flag === "-r";
    if ((resume || flag === "--session-id") && UUID.test(value)) sessionId = value;
    else if (resume) resumes = true;
  });
  if (forks) return { tool, sessionId: null, resumes: false };
  return { tool, sessionId, resumes: resumes && !sessionId };
}
