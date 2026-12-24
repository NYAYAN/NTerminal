import { create } from "zustand";

import { t } from "../lib/i18n";
import { api } from "../lib/ipc";
import type { McpConfig, McpStatus } from "../types";
import { useStore } from "./useStore";

/**
 * MCP sunucusunun durumu.
 *
 * `settings.json`da DEĞİL: ayarlar dışa aktarılıyor ve MCP'nin kendi ayar
 * aracından değişebiliyor; izinler ikisinden de geçmemeli. Kaydı Rust tutuyor,
 * burası yalnızca Ayarlar bölümünün gördüğü kopya.
 */
interface McpState {
  status: McpStatus | null;
  load: () => Promise<void>;
  change: (patch: Partial<McpConfig>) => Promise<void>;
  /** Panoya Rust yazıyor: jeton arayüze hiç gelmiyor. */
  copy: (what: "command" | "token") => Promise<void>;
  renewToken: () => Promise<void>;
}

const failed = (err: unknown) => useStore.getState().toast(String(err), "err");

export const useMcp = create<McpState>((set, get) => ({
  status: null,

  async load() {
    await api.mcpStatus().then((status) => set({ status }), failed);
  },

  async change(patch) {
    const current = get().status;
    if (!current) return;
    await api
      .mcpConfigure({ ...current.config, ...patch })
      .then((status) => set({ status }), failed);
  },

  async copy(what) {
    await api
      .mcpCopy(what)
      .then(() => useStore.getState().toast(t("mcp.copied"), "ok"), failed);
  },

  async renewToken() {
    const ok = await useStore.getState().askConfirm({
      title: t("mcp.renewTitle"),
      message: t("mcp.renewMessage"),
      confirmLabel: t("mcp.renewToken"),
      danger: true,
    });
    if (!ok) return;
    await api
      .mcpRenewToken()
      .then(() => useStore.getState().toast(t("mcp.renewed"), "ok"), failed);
  },
}));
