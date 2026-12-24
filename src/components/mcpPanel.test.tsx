// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { McpConfig, McpStatus } from "../types";

const h = vi.hoisted(() => ({
  status: null as unknown as McpStatus,
  mcpConfigure: vi.fn(),
  mcpCopy: vi.fn(async () => {}),
  mcpRenewToken: vi.fn(async () => {}),
}));

vi.mock("../lib/ipc", () => ({
  api: new Proxy(
    { ...h, mcpStatus: async () => h.status } as Record<string, unknown>,
    { get: (target, name: string) => target[name] ?? (async () => undefined) },
  ),
  onPtyExit: async () => () => {},
}));

const { setLanguage } = await import("../lib/i18n");
const { resolveConfirm, useStore } = await import("../store/useStore");
const { useMcp } = await import("../store/useMcp");
const { McpPanel } = await import("./McpPanel");

const config: McpConfig = { enabled: false, port: 47821, read: true, write: false, run: "off" };
const status = (patch: Partial<McpStatus> = {}): McpStatus => ({
  config, running: false, url: "http://127.0.0.1:47821/mcp", error: null, ...patch,
});

async function open(value: McpStatus) {
  h.status = value;
  render(<McpPanel />);
  await act(async () => {});
}

beforeEach(() => {
  setLanguage("tr");
  useMcp.setState({ status: null });
  h.mcpConfigure.mockImplementation(async (next: McpConfig) =>
    status({ config: next, running: next.enabled }),
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Ayarlar › MCP", () => {
  it("açınca yalnızca o ayar değişiyor ve adres görünüyor", async () => {
    await open(status());
    expect(screen.getByText("Kapalı", { selector: ".mcp-status" })).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByLabelText("MCP sunucusunu çalıştır")));
    expect(h.mcpConfigure).toHaveBeenCalledWith({ ...config, enabled: true });
    expect(screen.getByText("http://127.0.0.1:47821/mcp")).toBeTruthy();
  });

  it("dolu port kullanıcının dilinde anlatılıyor", async () => {
    await open(status({ config: { ...config, enabled: true }, error: "in-use" }));
    expect(screen.getByText(/başka bir program kullanıyor/)).toBeTruthy();
  });

  it("token onaysız yenilenmiyor", async () => {
    await open(status());
    fireEvent.click(screen.getByText("Yenile"));
    resolveConfirm(useStore.getState().ui.confirm!.id, false);
    await act(async () => {});
    expect(h.mcpRenewToken).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Yenile"));
    resolveConfirm(useStore.getState().ui.confirm!.id, true);
    await act(async () => {});
    expect(h.mcpRenewToken).toHaveBeenCalledTimes(1);
  });

  it("kopyalama değeri arayüze getirmiyor", async () => {
    await open(status());
    await act(async () => void fireEvent.click(screen.getByText("Bağlantı komutunu kopyala")));
    expect(h.mcpCopy).toHaveBeenCalledWith("command");
  });
});
