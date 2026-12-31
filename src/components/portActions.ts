import { t } from "../lib/i18n";
import { api } from "../lib/ipc";
import type { MsgKey } from "../lib/messages";
import { isEnding, sharedAs, type PortItem } from "../lib/portItems";
import { hotReloadOf, isHotReload, type ProjectRow } from "../lib/projects";
import { usePorts } from "../store/usePorts";
import { sessions, useStore } from "../store/useStore";
import type { LanOpened, LanStatus, OpenPort } from "../types";
import type { MenuEntry } from "./ContextMenu";

/**
 * "Portlar ve projeler" satırının yaptıkları ve sağ tık menüsü. Tablo ile
 * ayrıntı paneli aynı işleri buradan çağırıyor.
 */

export const openUrl = (url: string) => void api.openExternal(url).catch(() => {});

/** Sunucunun sekmesine yazdığı adres (`https` olabilir), yoksa `http`. */
export function urlOf({ port, tabId }: OpenPort): string {
  const urls = (tabId && sessions.get(tabId)?.runUrls()) || [];
  return urls.find((url) => url.endsWith(`:${port}`)) ?? `http://localhost:${port}`;
}

/** Aynı ağdakilerin açacağı adres; kapalıysa ya da ağ yoksa `null`. */
export function networkUrlOf(port: OpenPort, lan: LanStatus | null): string | null {
  if (!lan?.address) return null;
  // Kendisi ağa açık olanın adresi kendi yazdığı: `https` olabilir.
  if (port.exposed) return `${new URL(urlOf(port)).protocol}//${lan.address}:${port.port}`;
  const shared = sharedAs(port, lan);
  return shared ? `http://${lan.address}:${shared.at}` : null;
}

export const copyText = (text: string) =>
  navigator.clipboard.writeText(text).then(
    () => true,
    () => {
      useStore.getState().toast(t("common.clipboardFailed"), "err");
      return false;
    },
  );

export const revealFolder = (path: string) =>
  void api.revealInExplorer(path).catch(() => {});

/** Sekmeye giden sayfayı kapatıyor (`setActiveTab`). */
export const goToTab = (tabId: string) => useStore.getState().setActiveTab(tabId);

export function openTabIn(folder: string, groupId?: string) {
  useStore.getState().addTab({ groupId, cwd: folder });
}

export const openMcpSettings = () =>
  useStore.getState().setUi({ settingsOpen: true, settingsSection: "mcp" });

export const runCommand = (project: ProjectRow, command: string) =>
  void usePorts.getState().run({ path: project.path, groupId: project.group.id }, command);

/** Çalışırken de derliyor (bkz. `usePorts.build`). */
export function buildProject({ path, group, serving }: ProjectRow, command: string) {
  void usePorts.getState().build({ path, groupId: group.id, serving }, command);
  if (serving && isHotReload(serving.command)) {
    useStore.getState().toast(t("ports.rebuildAsked"), "info");
  }
}

/** Ctrl+C'ye uymayan komutun portu, sorularak kapatılıyor. */
export async function stopTab(tabId: string) {
  const ports = (usePorts.getState().ports ?? []).filter((port) => port.tabId === tabId);
  if (await usePorts.getState().stop(tabId)) return;
  if (!usePorts.getState().waiting[tabId] && ports.length > 0) await killPorts(ports);
}

const listed = (ports: OpenPort[]) => ({
  name: [...new Set(ports.map(({ process, pid }) => process || `PID ${pid}`))].join(", "),
  ports: ports.map(({ port }) => `:${port}`).join(" "),
});

/**
 * Portları açan süreçleri kapatır. Kaydedilmemiş işi olabilir ve komutunu biz
 * başlatmadık: her zaman soruluyor.
 *
 * Windows hizmeti öldürülmüyor, durduruluyor ve Windows izin istiyor; izin
 * penceresi "sc.exe" yazdığı için ne olacağı önce burada söyleniyor. Hizmet
 * olmayan bir programa yetmediğimiz ancak deneyince belli oluyor.
 */
export async function killPorts(ports: OpenPort[]) {
  // Aynı süreç birden çok port açabiliyor; bir kez kapatılıyor.
  const once = (list: OpenPort[]) => [...new Map(list.map((port) => [port.pid, port])).values()];
  const { askConfirm } = useStore.getState();
  const { kill } = usePorts.getState();
  const programs = ports.filter((port) => !port.service);
  if (programs.length > 0) {
    const ok = await askConfirm({
      title: t("ports.killTitle"),
      message: t("ports.killMessage", listed(programs)),
      confirmLabel: t("ports.stop"),
      danger: true,
    });
    if (!ok) return;
  }
  for (const port of once(programs)) {
    if ((await kill(port)) !== "needsAdmin") continue;
    const ok = await askConfirm({
      title: t("ports.adminTitle"),
      message: t("ports.adminMessage", listed(ports.filter(({ pid }) => pid === port.pid))),
      confirmLabel: t("ports.adminConfirm"),
      danger: true,
    });
    if (ok) await kill(port, true);
  }
  for (const port of once(ports.filter(({ service }) => service))) {
    const ok = await askConfirm({
      title: t("ports.serviceTitle"),
      message: t("ports.serviceMessage", {
        ...listed(ports.filter(({ pid }) => pid === port.pid)),
        service: port.service!.display,
      }),
      detail: t("ports.serviceDetail"),
      confirmLabel: t("ports.stop"),
      danger: true,
    });
    if (ok) await kill(port, true);
  }
}

/** Uygulamanın ağa neden açılmadığı. */
const NOT_SHARED: Partial<Record<LanOpened["kind"], MsgKey>> = {
  blocked: "ports.lanStillBlocked",
  locked: "ports.lanLocked",
  notHttp: "ports.lanNotHttp",
  offline: "ports.lanOffline",
};

/**
 * Uygulamayı aynı ağdakilere açar. Ağ herkese açıksa ya da güvenlik duvarı
 * engelliyorsa önce soruluyor, ikisi de en çok bir kez.
 */
export async function shareApp({ name, ports: [port] }: PortItem) {
  const { askConfirm, toast } = useStore.getState();
  let sure = false;
  let allowed = false;
  for (;;) {
    const result = await api
      .lanOpen(port.pid, port.port, port.tabId, sure)
      .catch(() => null);
    if (result?.kind === "open") return;
    if (result?.kind === "ask" && !sure) {
      const { network, public: open } = result;
      sure = await askConfirm({
        title: t(open ? "ports.lanPublicTitle" : "ports.lanAskTitle"),
        message: t(open ? "ports.lanPublicMessage" : "ports.lanAskMessage", { name, network }),
        detail: t("ports.lanUntil"),
        confirmLabel: t(open ? "ports.lanPublicConfirm" : "ports.lanAskConfirm"),
        guarded: true,
      });
      if (!sure) return;
    } else if (result?.kind === "blocked" && !allowed) {
      allowed = await askConfirm({
        title: t("ports.lanBlockedTitle"),
        message: t("ports.lanBlockedMessage"),
        detail: t("ports.lanBlockedDetail"),
        confirmLabel: t("ports.adminConfirm"),
      });
      if (!allowed) return;
      if ((await api.lanAllow().catch(() => null)) === false) {
        return toast(t("ports.lanDeclined", { name }), "info");
      }
    } else {
      return toast(t((result && NOT_SHARED[result.kind]) ?? "ports.lanFailed", { name }), "err");
    }
  }
}

export const unshareApp = ({ ports: [port] }: PortItem) =>
  api.lanClose(port.port).catch(() => {});

/**
 * Satırın "Durdur"u: süren komut Ctrl+C ile, geri kalanı süreci kapatarak.
 * İşletim sisteminin süreçlerinde, sahibi okunamayanlarda ve bizde yok.
 */
export function stopOf(item: PortItem): { run: () => void; disabled: boolean } | null {
  const { tabId, stoppable, state, project } = item;
  const ports = [...item.ports, ...item.helpers];
  if (state === "idle" && project?.building) {
    const { tabId: at } = project.building;
    return { run: () => void stopTab(at), disabled: false };
  }
  if (tabId && (stoppable || isEnding(item))) {
    return { run: () => void stopTab(tabId), disabled: isEnding(item) };
  }
  if (ports.length > 0 && ports.every((port) => port.pid && !port.system && !port.own)) {
    return { run: () => void killPorts(ports), disabled: false };
  }
  return tabId ? { run: () => void stopTab(tabId), disabled: true } : null;
}

/** Çalışanı Hot Reload'a geçiren ya da duranı onunla başlatan iş; yoksa `null`. */
export function hotReloadAction(item: PortItem): { command: string; run: () => void } | null {
  const { project, tabId, state, stoppable } = item;
  if (!project) return null;
  if (state === "idle") {
    const command = project.starts.find(isHotReload);
    return command ? { command, run: () => runCommand(project, command) } : null;
  }
  const command = project.serving && hotReloadOf(project.serving.command);
  if (!command || !tabId || !stoppable || isEnding(item)) return null;
  return { command, run: () => void usePorts.getState().restart(tabId, command) };
}

export const restartTab = (tabId: string) => void usePorts.getState().restart(tabId);

// --------------------------------------------------------------- menüler

/** Birden çok derleme komutu olan projede hangisi. */
export const buildMenu = (project: ProjectRow): MenuEntry[] =>
  project.builds.map((command) => ({
    kind: "item",
    label: command,
    run: () => buildProject(project, command),
  }));

/**
 * Satırın menüsü (İSTEK: "başlat derle gibi komutlar var, bunlar çok büyük
 * compact olmalı"). Her iş TEK satır: en uygun komutu sağında yazıyor, geri
 * kalan komutlar tek alt menüde.
 */
export function itemMenu(item: PortItem): MenuEntry[] {
  const { ports, tabId, project, folder, stoppable } = item;
  const stop = stopOf(item);
  const actions = [
      ...(project ? projectMenu(item, project) : []),
      ...(tabId
        ? [
            entry(t("ports.restart"), () => restartTab(tabId), {
              disabled: !stoppable || isEnding(item),
            }),
          ]
        : []),
      ...(stop ? [entry(t("ports.stop"), stop.run, { disabled: stop.disabled, danger: true })] : []),
  ];
  // Odak ilk satırda açılıyor: tek işi "Durdur" olan programda o adres.
  const sections: MenuEntry[][] = [
    ...(project || tabId ? [actions, portsMenu(ports)] : [portsMenu(ports), actions]),
    [
      ...(tabId ? [entry(t("ports.goToTab"), () => goToTab(tabId))] : []),
      ...(folder ? folderMenu(folder, item.group?.id) : []),
    ],
  ];
  return sections
    .filter((entries) => entries.length > 0)
    .flatMap((entries, at): MenuEntry[] => (at === 0 ? entries : [{ kind: "separator" }, ...entries]));
}

const entry = (
  label: string,
  run: () => void,
  rest: { hint?: string; disabled?: boolean; danger?: boolean } = {},
): MenuEntry => ({ kind: "item", label, run, ...rest });

function projectMenu(item: PortItem, project: ProjectRow): MenuEntry[] {
  const { starts, builds, others } = project;
  const start = item.state === "idle" ? starts[0] : undefined;
  const hot = hotReloadAction(item);
  const shown = [start, hot?.command, builds[0]];
  const rest = [...starts, ...builds, ...others].filter((command) => !shown.includes(command));
  return [
    ...(start ? [entry(t("ports.start"), () => runCommand(project, start), { hint: start })] : []),
    ...(hot && hot.command !== start
      ? [entry(t("ports.hotReload"), hot.run, { hint: hot.command })]
      : []),
    ...(builds[0]
      ? [
          entry(t("ports.build"), () => buildProject(project, builds[0]), {
            hint: builds[0],
            disabled: isEnding(item) || !!project.building,
          }),
        ]
      : []),
    ...(rest.length > 0
      ? ([
          {
            kind: "submenu",
            label: t("ports.others"),
            entries: rest.map((command) =>
              entry(command, () =>
                builds.includes(command)
                  ? buildProject(project, command)
                  : runCommand(project, command),
              ),
            ),
          },
        ] satisfies MenuEntry[])
      : []),
  ];
}

function portsMenu(ports: OpenPort[]): MenuEntry[] {
  if (ports.length === 1) return portMenu(ports[0]);
  return ports.map((port) => ({
    kind: "submenu",
    label: String(port.port),
    entries: portMenu(port),
  }));
}

function portMenu(port: OpenPort): MenuEntry[] {
  const url = urlOf(port);
  const secure = `https://localhost:${port.port}`;
  return [
    ...[...new Set([url, secure])].map(
      (address): MenuEntry => ({
        kind: "item",
        label: t("ports.open", { url: address }),
        run: () => openUrl(address),
      }),
    ),
    { kind: "item", label: t("ports.copy"), run: () => void copyText(url) },
  ];
}

const folderMenu = (folder: string, groupId?: string): MenuEntry[] => [
  { kind: "item", label: t("ports.openTab"), run: () => openTabIn(folder, groupId) },
  { kind: "item", label: t("common.revealFolder"), run: () => revealFolder(folder) },
];
