import { useEffect } from "react";

import { useT } from "../lib/i18n";
import { LIMITS } from "../lib/settingsLimits";
import { useMcp } from "../store/useMcp";
import type { McpRun } from "../types";
import { NumberField } from "./NumberField";
import { SettingHint } from "./SettingHint";
import { SettingRow } from "./SettingRow";

/** Ayarlar › MCP: sunucu, izinler ve istemciyi bağlama. */
export function McpPanel() {
  const t = useT();
  const status = useMcp((s) => s.status);
  const { load, change, copy, renewToken } = useMcp.getState();
  useEffect(() => void load(), [load]);
  if (!status) return null;
  const { config } = status;

  return (
    <>
      <div className="section">
        <h3>{t("mcp.server")}</h3>
        <SettingRow>
          <div className="check-row" data-setting="mcp.enabled">
            <input
              id="mcpEnabled"
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => void change({ enabled: e.target.checked })}
            />
            <label htmlFor="mcpEnabled">{t("mcp.enabled")}</label>
          </div>
          <SettingHint>{t("mcp.enabledHint")}</SettingHint>
        </SettingRow>
        <div className="field">
          <label>{t("mcp.status")}</label>
          <span className="mcp-status">
            <i className={status.running ? "on" : status.error ? "err" : ""} aria-hidden="true" />
            {t(status.running ? "mcp.running" : status.error ? "mcp.failed" : "mcp.stopped")}
            {status.running && <span className="mono dim">{status.url}</span>}
          </span>
          {status.error && (
            <div className="hintline warn">
              {status.error === "in-use" ? t("mcp.portInUse") : status.error}
            </div>
          )}
        </div>
        <div className="field" data-setting="mcp.port">
          <label>{t("mcp.port")}</label>
          <NumberField
            value={config.port}
            limit={LIMITS.mcpPort}
            onCommit={(port) => void change({ port })}
          />
          <SettingHint>{t("mcp.portHint")}</SettingHint>
        </div>
      </div>

      <div className="section">
        <h3>{t("mcp.permissions")}</h3>
        <SettingRow>
          <div className="check-row" data-setting="mcp.read">
            <input
              id="mcpRead"
              type="checkbox"
              checked={config.read}
              onChange={(e) => void change({ read: e.target.checked })}
            />
            <label htmlFor="mcpRead">{t("mcp.read")}</label>
          </div>
          <SettingHint>{t("mcp.readHint")}</SettingHint>
        </SettingRow>
        <SettingRow>
          <div className="check-row" data-setting="mcp.write">
            <input
              id="mcpWrite"
              type="checkbox"
              checked={config.write}
              onChange={(e) => void change({ write: e.target.checked })}
            />
            <label htmlFor="mcpWrite">{t("mcp.write")}</label>
          </div>
          <SettingHint>{t("mcp.writeHint")}</SettingHint>
        </SettingRow>
        <div className="field" data-setting="mcp.run">
          <label>{t("mcp.run")}</label>
          <select
            value={config.run}
            onChange={(e) => void change({ run: e.target.value as McpRun })}
          >
            <option value="off">{t("mcp.runOff")}</option>
            <option value="ask">{t("mcp.runAsk")}</option>
            <option value="on">{t("mcp.runOn")}</option>
          </select>
          <SettingHint>{t("mcp.runHint")}</SettingHint>
        </div>
      </div>

      <div className="section">
        <h3>{t("mcp.connection")}</h3>
        <div className="field" data-setting="mcp.claude">
          <label>{t("mcp.claude")}</label>
          <div className="mcp-actions">
            <button className="outline" onClick={() => void copy("command")}>
              {t("mcp.copyCommand")}
            </button>
          </div>
          <SettingHint>{t("mcp.claudeHint")}</SettingHint>
        </div>
        <div className="field" data-setting="mcp.token">
          <label>{t("mcp.token")}</label>
          <div className="mcp-actions">
            <button className="outline" onClick={() => void copy("token")}>
              {t("mcp.copyToken")}
            </button>
            <button className="outline" onClick={() => void renewToken()}>
              {t("mcp.renewToken")}
            </button>
          </div>
          <SettingHint>{t("mcp.tokenHint")}</SettingHint>
        </div>
      </div>
    </>
  );
}
