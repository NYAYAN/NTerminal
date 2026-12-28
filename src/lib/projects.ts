import type { Group, OpenPort, Project } from "../types";
import { relativePath, sameDir } from "./dirs";
import type { SuggestEntry } from "./suggest";

/**
 * "Portlar ve projeler" sayfasının kuralları: hangi komut başlatıyor, hangisi
 * derliyor; hangi port hangi sekmenin ve projenin.
 */

export type Role = "start" | "build";

/** Paket yöneticileri: işi, çalıştırdıkları betiğin adı söylüyor. */
const MANAGERS = new Set(["npm", "pnpm", "yarn", "bun"]);
/** Alt komutu olmadan da sunucu açanlar. */
const SERVERS = new Set([
  ...["vite", "nodemon", "uvicorn", "http-server", "http.server", "live-server"],
  ...["gunicorn", "hypercorn", "daphne", "waitress-serve", "streamlit", "puma", "rackup", "air"],
]);
/** Bir komutta birden çok görev alanlar: `mvn clean package`, `gradlew :api:bootRun`. */
const JVM = new Set(["gradle", "gradlew", "mvn", "mvnw"]);
const TOOLS = new Set([
  ...MANAGERS,
  ...SERVERS,
  ...["ng", "next", "nuxt", "nuxi", "astro", "remix", "expo", "nest", "react-scripts", "tauri"],
  ...["vue-cli-service", "dotnet", "cargo", "go", "docker", "docker-compose", "python", "python3"],
  ...["py", "flask", "fastapi", "make", ...JVM, "java", "quarkus", "mn", "php", "artisan"],
  ...["symfony", "rails", "hugo", "jekyll", "mix", "deno", "func"],
]);
/** Asıl aracın ya da alt komutun önünde duran sözcükler. */
const CARRIERS = /^(npx|pnpx|bunx|sudo|call|&|cross-env|compose|tauri|manage\.py|exec|task|\w+=.*)$/i;
/** Komutu kendi ortamında çalıştıranlar: `uv run flask run`, `bundle exec rails s`. */
const WRAPPED = /^\s*((poetry|uv|pipenv|pdm|hatch)\s+run|bundle\s+exec|(ruby|php)(?=\s+(bin[\\/]rails|artisan)\b))\s+/i;
/** Değeri ayrı sözcük olan bayraklar: `docker compose -f x.yml up`. */
const VALUE_FLAG = /\s(--(prefix|cwd|dir|filter|workspace|file|profile|env-file|app)|-[CFfwp])[ =]\S+/g;

const ROLES: Record<string, Role> = {
  ...{ start: "start", serve: "start", dev: "start", develop: "start", run: "start", up: "start" },
  ...{ watch: "start", runserver: "start", bootrun: "start", "spring-boot": "start" },
  ...{ build: "build", bundle: "build", compile: "build", assemble: "build", dist: "build" },
};
/** Yalnızca Maven ve Gradle'da: `npm install` derleme değil. */
const JVM_ROLES: Record<string, Role> = {
  ...ROLES,
  ...{ quarkusdev: "start", appstart: "start", tomcatrun: "start", start: "start" },
  ...{ package: "build", install: "build", jar: "build", war: "build", bootjar: "build" },
};

/** Komut zincirinin halkaları. */
const LINKS = /&&|\|\||;/;

/** Halkanın aracı ve ardından gelen adlar, asıl alt komut başta: `npm run dev` → `npm`, `dev`. */
function parse(link: string): { tool: string; names: string[] } {
  const words = link.replace(WRAPPED, "").replace(VALUE_FLAG, "").trim().split(/\s+/);
  while (words.length > 0 && CARRIERS.test(words[0]) && !/^tauri$/i.test(words[0])) words.shift();
  let tool = toolName(words.shift());
  if (/^py(thon3?)?$/.test(tool) && words[0] === "-m") tool = toolName(words.splice(0, 2)[1]);
  const names = words.filter((word) => !word.startsWith("-"));
  if (MANAGERS.has(tool) && names[0] === "run") names.shift();
  while (names.length > 0 && CARRIERS.test(names[0])) names.shift();
  return { tool, names };
}

/**
 * Komut bir projeyi başlatıyor mu, derliyor mu; ikisi de değilse `null`.
 *
 * `publish` yalnızca .NET'te derleme: `npm publish` ile `cargo publish` paketi
 * herkese açık bir kayda yolluyor.
 */
export function commandRole(command: string | null): Role | null {
  let role: Role | null = null;
  for (const link of (command ?? "").split(LINKS)) {
    const { tool, names } = parse(link);
    if (!TOOLS.has(tool)) continue;
    const name = names[0]?.split(":")[0].toLowerCase() ?? "";
    if (tool === "dotnet" && name === "publish") role = "build";
    else if (JVM.has(tool)) role = jvmRole(names) ?? role;
    else if (isServerCall(tool, name, link)) role = "start";
    else role = ROLES[name] ?? (SERVERS.has(tool) ? "start" : role);
  }
  return role;
}

/** Görevler sırayla koşuyor; başlatan varsa iş o. Görevin adı son `:`den sonra. */
function jvmRole(names: string[]): Role | null {
  const roles = names.map((name) => JVM_ROLES[name.split(":").pop()!.toLowerCase()]);
  return roles.find((role) => role === "start") ?? roles.find(Boolean) ?? null;
}

/** Sunucuyu kendi diliyle başlatanlar: `java -jar`, `php -S`, `rails s`, `mix phx.server`. */
function isServerCall(tool: string, name: string, link: string): boolean {
  if (tool === "java") return /\s-jar\s/.test(link);
  if (tool === "php") return /\s-S\s/.test(link);
  if (tool === "mix") return name === "phx.server";
  return ["rails", "hugo", "symfony"].includes(tool) && ["s", "server"].includes(name);
}

/** Yayın ayarıyla mı: çıktısı ayrı klasöre gidiyor. */
const isRelease = (command: string) => /\s(--release|(-c|--configuration)[ =]release)\b/i.test(command);

/** Tek halkalı komutun aracı ve alt komutu; zincirde `null`. */
function single(command: string): { tool: string; name: string } | null {
  if (LINKS.test(command)) return null;
  const { tool, names } = parse(command);
  return { tool, name: names[0]?.toLowerCase() ?? "" };
}

/**
 * Çalışan programın dosyası bu derlemenin çıktısı mı. Windows çalışan dosyanın
 * üstüne yazdırmıyor: `dotnet run` açıkken `dotnet build` "being used by another
 * process" diye düşüyor.
 */
export function buildNeedsStop(serving: string, build: string): boolean {
  const { tool } = parse(serving.split(LINKS).pop() ?? "");
  const { tool: builder } = parse(build.split(LINKS).pop() ?? "");
  return (
    tool === builder && (tool === "dotnet" || tool === "cargo") && isRelease(serving) === isRelease(build)
  );
}

/** `dotnet watch`: kaydedilen değişikliği çalışan uygulamaya işliyor (Hot Reload). */
export function isHotReload(command: string | null): boolean {
  const at = single(command ?? "");
  return at?.tool === "dotnet" && at.name === "watch";
}

/** `dotnet run`ın aynı seçeneklerle Hot Reload'lu hali; karşılığı yoksa `null`. */
export function hotReloadOf(command: string | null): string | null {
  const at = single(command ?? "");
  if (at?.tool !== "dotnet" || at.name !== "run") return null;
  // Seçeneksizi projenin listesindeki `dotnet watch`ın aynısı; iki kez yazmasın.
  return command!.trim().replace(/(\s)run\b/i, "$1watch run").replace(/ run$/i, "");
}

/** Listede yazan kısa ad: `npm run dev` → `dev`, `cargo build --release` → `build`. */
export function commandName(command: string): string {
  const { tool, names } = parse(command.split(LINKS).pop() ?? "");
  return (JVM.has(tool) ? names.at(-1) : names[0]) ?? (tool || command);
}

/** `C:\nvm\npm.cmd` → `npm`. */
function toolName(word = ""): string {
  const name = word.replace(/^.*[\\/]/, "").toLowerCase();
  return name.replace(/\.(exe|cmd|bat|ps1)$/, "");
}

/** Klasörde kullanılmış komutlardan kaçı hatırlatılıyor. */
const USED_MAX = 4;

/** Klasörde bu işi yapmış komutlar, en yenisi önce. */
function used(history: readonly SuggestEntry[], dir: string, role: Role): string[] {
  const out = new Set<string>();
  for (const { command, cwd } of history) {
    if (out.size === USED_MAX) break;
    if (cwd && !command.includes("\n") && commandRole(command) === role && sameDir(cwd, dir)) {
      out.add(command);
    }
  }
  return [...out];
}

/** Bir sekmede çalışan komut. */
export interface TabRun {
  tabId: string;
  command: string;
}

export interface ProjectRow {
  path: string;
  name: string;
  /** Yeni sekmenin açılacağı grup. */
  group: Group;
  /** En uygunu önce: klasörde en son kullanılan, sonra dosyalardan çıkanlar. */
  starts: string[];
  builds: string[];
  others: string[];
  /** Betik komutu → çalıştırdığı satır (`Project.scripts`). */
  scripts: Record<string, string>;
  serving: TabRun | null;
  building: TabRun | null;
  /** N-Terminal'in dışında açtığı portlar. */
  outside: OpenPort[];
}

/** Portu olan bir sekme; `tabId` yoksa N-Terminal'in kendisi (MCP sunucusu). */
export interface ServerRow {
  tabId: string | null;
  group: Group | null;
  name: string;
  command: string | null;
  running: boolean;
  /** Sunucunun portları, adresi yazılan başta; daha açılmadıysa boş. */
  ports: OpenPort[];
  /** Aracın kendi kullandığı portlar (bkz. `splitPorts`). */
  helpers: OpenPort[];
  project: ProjectRow | null;
}

/** İşletim sisteminin boş port isteyene verdiği aralığın başı. */
const EPHEMERAL = 49_152;
const isEphemeral = ({ port }: OpenPort) => port >= EPHEMERAL;
/**
 * Hata ayıklayıcının ve tarayıcı yenilemesinin bilinen portları: Java, Node,
 * Vite, LiveReload (Spring Boot DevTools). Uygulamadan önce açılıyorlar.
 */
const TOOL_PORTS = new Set([5005, 9229, 9230, 24_678, 35_729]);

/**
 * Sekmenin portlarından hangisi sunucunun.
 *
 * ÖLÇÜLEN HATA: `dotnet watch` tarayıcıyı yenilemek için kendine rastgele iki
 * port açıyor (59092, 59093), sunucununki (5159) saniyeler sonra geliyor. Sayfa
 * ilk gördüğü portu gösterip "başladı" diyordu. Sunucu adresini çıktısına
 * yazıyor: `announced` ona göre başta. Yazılmamış ve rastgele aralıktan olan
 * port sunucu komutunda yardımcı sayılıyor; Gradle ve JMX de öyle açıyor.
 *
 * `command`: çalışan komut; çalışmıyorsa `null`, o zaman hepsi sunucunun.
 */
export function splitPorts(
  open: readonly OpenPort[],
  announced: readonly number[],
  command: string | null,
): { ports: OpenPort[]; helpers: OpenPort[] } {
  const at = ({ port }: OpenPort) => {
    const index = announced.indexOf(port);
    return index < 0 ? announced.length : index;
  };
  const isHelper = (port: OpenPort) =>
    command !== null &&
    !announced.includes(port.port) &&
    (TOOL_PORTS.has(port.port) || (commandRole(command) === "start" && isEphemeral(port)));
  return {
    ports: open
      .filter((port) => !isHelper(port))
      .sort((a, b) => at(a) - at(b) || Number(isEphemeral(a)) - Number(isEphemeral(b))),
    helpers: open.filter(isHelper),
  };
}

/** Uygulamayı komutun değil, arkada yaşayan hizmetinin açtığı araçlar. */
export const runsInDaemon = (command: string | null) =>
  /^gradlew?$/.test(single(command ?? "")?.tool ?? "");

/** Bilgisayardaki bir program ve portları. */
export interface ProgramRow {
  name: string;
  folder: string | null;
  ports: OpenPort[];
}

export interface PortsView {
  servers: ServerRow[];
  /** Portu olmayanlar; olanlar `servers` içinde. */
  projects: ProjectRow[];
  computer: ProgramRow[];
  system: ProgramRow[];
}

/** Klasörlerin tarandığı gruplarla birlikte bir proje. */
export interface FoundProject {
  path: string;
  commands: string[];
  scripts: Record<string, string>;
  groupIds: string[];
}

export function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** Taranacak klasörler: grupların ana klasörü ve sekmelerin bulunduğu yerler. */
export function projectFolders(groups: readonly Group[]) {
  const out: { path: string; deep: boolean; groupIds: string[] }[] = [];
  const add = (path: string | null, deep: boolean, groupId: string) => {
    if (!path) return;
    const known = out.find((folder) => sameDir(folder.path, path));
    if (!known) return void out.push({ path, deep, groupIds: [groupId] });
    known.deep ||= deep;
    if (!known.groupIds.includes(groupId)) known.groupIds.push(groupId);
  };
  for (const group of groups) {
    add(group.defaultCwd, true, group.id);
    for (const tab of group.tabs) add(tab.cwd, false, group.id);
  }
  return out;
}

export function withGroups(
  found: readonly Project[],
  folders: readonly { groupIds: string[] }[],
): FoundProject[] {
  return found.map(({ path, commands, scripts, sources }) => ({
    path,
    commands,
    scripts,
    groupIds: [...new Set(sources.flatMap((at) => folders[at]?.groupIds ?? []))],
  }));
}

export function buildPorts(input: {
  ports: readonly OpenPort[];
  projects: readonly FoundProject[];
  groups: readonly Group[];
  activeGroupId: string | null;
  running: Record<string, boolean>;
  history: readonly SuggestEntry[];
  /** Sekmede çalışan komutun çıktısına yazdığı portlar. */
  announced: (tabId: string) => number[];
}): PortsView {
  const { history, running } = input;
  // Rastgele aralıktan olan sonda: programın asıl portu çoğunlukla sabit.
  const ports = [...input.ports].sort((a, b) => Number(isEphemeral(a)) - Number(isEphemeral(b)));
  // Etkin grubun projeleri üstte, ötekiler raydaki sırayla.
  const groups = [...input.groups].sort(
    (a, b) => Number(b.id === input.activeGroupId) - Number(a.id === input.activeGroupId),
  );
  const projects = groups.flatMap((group) =>
    input.projects
      .filter(({ groupIds }) => groups.find(({ id }) => groupIds.includes(id)) === group)
      .map(({ path, commands, scripts }): ProjectRow => {
        const ofRole = (role: Role | null) => commands.filter((c) => commandRole(c) === role);
        const known = (role: Role) => [
          ...new Set([...used(history, path, role), ...ofRole(role)]),
        ];
        return {
          path,
          name: baseName(path),
          group,
          starts: known("start"),
          builds: known("build"),
          others: ofRole(null),
          scripts,
          serving: null,
          building: null,
          outside: ports.filter((p) => !p.tabId && p.folder && sameDir(p.folder, path)),
        };
      }),
  );
  /** Klasörün içinde olduğu en yakın proje. */
  const projectAt = (dir: string | null) =>
    projects
      .filter(({ path }) => dir && (sameDir(path, dir) || relativePath(path, dir) !== null))
      .sort((a, b) => b.path.length - a.path.length)[0] ?? null;

  const servers: ServerRow[] = [];
  for (const group of groups) {
    for (const tab of group.tabs) {
      const open = ports.filter((p) => p.tabId === tab.id);
      const command = tab.lastCommand;
      const folder = open.find((p) => p.folder)?.folder ?? tab.cwd;
      const project = projectAt(folder);
      const role = running[tab.id] ? commandRole(command) : null;
      if (project && command && role) {
        project[role === "start" ? "serving" : "building"] ??= { tabId: tab.id, command };
      }
      if (open.length === 0) continue;
      servers.push({
        tabId: tab.id,
        group,
        name: project?.name ?? (folder ? baseName(folder) : open[0].process),
        command,
        running: !!running[tab.id],
        ...splitPorts(open, input.announced(tab.id), running[tab.id] ? command : null),
        project,
      });
    }
  }
  const own = ports.filter((p) => p.own && !p.tabId);
  if (own.length > 0) {
    const row = { tabId: null, group: null, command: null, running: false, project: null };
    servers.push({ ...row, name: "", ports: own, helpers: [] });
  }
  const others = projects.filter((project) => !servers.some((row) => row.project === project));
  // Dışarıda çalışan projenin portu kendi satırında.
  const shown = new Set([
    ...servers.flatMap((row) => [...row.ports, ...row.helpers]),
    ...others.flatMap((project) => project.outside),
  ]);
  const rest = ports.filter((p) => !shown.has(p));
  return {
    servers: servers.sort((a, b) => firstPort(a) - firstPort(b)),
    projects: others,
    computer: programs(rest.filter((p) => !p.system)),
    system: programs(rest.filter((p) => p.system)),
  };
}

const firstPort = ({ ports, helpers }: ServerRow) => (ports[0] ?? helpers[0]).port;

/** Sürecin adından ne olduğu anlaşılmayan bilinen programlar. */
const PROGRAMS: Record<string, string> = {
  postgres: "PostgreSQL",
  mysqld: "MySQL",
  mariadbd: "MariaDB",
  mongod: "MongoDB",
  sqlservr: "SQL Server",
  "redis-server": "Redis",
  "com.docker.backend": "Docker Desktop",
  "docker-proxy": "Docker",
  wslrelay: "WSL",
  node: "Node.js",
  httpd: "Apache",
  w3wp: "IIS",
};

/** Programa göre toplar; sistemin aynı adlı süreçleri (`svchost`) tek satır. */
function programs(ports: readonly OpenPort[]): ProgramRow[] {
  const rows = new Map<string, ProgramRow>();
  for (const port of ports) {
    const { folder, pid, process, system } = port;
    const key = system ? process : String(pid);
    const row = rows.get(key);
    if (row) row.ports.push(port);
    else {
      const name = folder ? baseName(folder) : (PROGRAMS[process.toLowerCase()] ?? process);
      rows.set(key, { name, folder, ports: [port] });
    }
  }
  return [...rows.values()];
}
