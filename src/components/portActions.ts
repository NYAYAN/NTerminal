import { t } from "../lib/i18n";
import { api } from "../lib/ipc";
import { isEnding, type PortItem } from "../lib/portItems";
import type { ProjectRow } from "../lib/projects";
import { usePorts } from "../store/usePorts";
import { sessions, useStore } from "../store/useStore";
import type { OpenPort } from "../types";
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

export const stopTab = (tabId: string) => void usePorts.getState().stop(tabId);
export const restartTab = (tabId: string) => void usePorts.getState().restart(tabId);

// --------------------------------------------------------------- menüler

/** Birden çok derleme komutu olan projede hangisi. */
export const buildMenu = (project: ProjectRow): MenuEntry[] =>
  withHeader(t("ports.build"), commandItems(project, project.builds));

export function itemMenu(item: PortItem): MenuEntry[] {
  const { ports, tabId, project, folder, stoppable } = item;
  const fixed = !stoppable || isEnding(item);
  const sections: MenuEntry[][] = [
    portsMenu(ports),
    tabId
      ? [
          { kind: "item", label: t("ports.goToTab"), run: () => goToTab(tabId) },
          {
            kind: "item",
            label: t("ports.restart"),
            disabled: fixed,
            run: () => restartTab(tabId),
          },
          {
            kind: "item",
            label: t("ports.stop"),
            danger: true,
            disabled: fixed,
            run: () => stopTab(tabId),
          },
        ]
      : [],
    project ? commandsMenu(project) : [],
    folder ? folderMenu(folder, item.group?.id) : [],
  ];
  return sections
    .filter((entries) => entries.length > 0)
    .flatMap((entries, at): MenuEntry[] => (at === 0 ? entries : [{ kind: "separator" }, ...entries]));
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

function commandsMenu(project: ProjectRow): MenuEntry[] {
  const { starts, others } = project;
  return [
    ...withHeader(t("ports.start"), commandItems(project, starts)),
    ...buildMenu(project),
    ...(others.length > 0
      ? ([
          { kind: "submenu", label: t("ports.others"), entries: commandItems(project, others) },
        ] satisfies MenuEntry[])
      : []),
  ];
}

const folderMenu = (folder: string, groupId?: string): MenuEntry[] => [
  { kind: "item", label: t("ports.openTab"), run: () => openTabIn(folder, groupId) },
  { kind: "item", label: t("common.revealFolder"), run: () => revealFolder(folder) },
];

const commandItems = (project: ProjectRow, commands: string[]): MenuEntry[] =>
  commands.map((command) => ({
    kind: "item",
    label: command,
    run: () => runCommand(project, command),
  }));

const withHeader = (label: string, entries: MenuEntry[]): MenuEntry[] =>
  entries.length > 0 ? [{ kind: "header", label }, ...entries] : [];
