import type { ReactNode } from "react";

import { useT } from "../lib/i18n";
import { isMac } from "../lib/platform";
import { terminalFontSize } from "../lib/settingsLimits";
import { getTheme } from "../lib/themes";
import { useStore } from "../store/useStore";

/** Terminal satırının yazı tipine göre doğal yüksekliği (Cascadia Mono). */
const NATURAL_LINE = 1.17;

/**
 * Seçilen renk, yazı tipi ve imleçle küçük bir terminal. Sıkı'da görünüm
 * ayarları tam sayfada: terminal arkada kalıyor ve değişikliğin sonucu
 * görünmüyordu. Dar pencerede yer yok, `compact.css` gizliyor.
 */
export function AppearancePreview() {
  const t = useT();
  const appearance = useStore((s) => s.settings.appearance);
  const x = getTheme(appearance.theme).xterm;
  const color = (value: string | undefined, text: ReactNode) => (
    <span style={{ color: value }}>{text}</span>
  );

  return (
    <aside className="set-preview" aria-hidden="true">
      <h3>{t("settings.preview")}</h3>
      <div
        className="set-sample"
        style={{
          background: x.background,
          color: x.foreground,
          fontFamily: appearance.fontFamily,
          fontSize: terminalFontSize(appearance),
          lineHeight: appearance.lineHeight * NATURAL_LINE,
          letterSpacing: appearance.letterSpacing,
        }}
      >
        <div className="set-sample-out">
          <div>
            {color(x.cyan, isMac() ? "~" : "PS")} {t("preview.folder")}
            {color(x.brightBlack, isMac() ? " % " : "> ")}
            {color(x.brightWhite ?? x.foreground, "npm test")}
          </div>
          <div>
            {color(x.green, " ✓ ")}
            {t("preview.passed")} {color(x.brightBlack, "(12)")}
          </div>
          <div>
            {color(x.red, " × ")}
            {t("preview.failed")} {color(x.brightBlack, "(9)")}
          </div>
          <div>
            {color(x.brightBlack, " Tests  ")}
            {color(x.red, "1 failed")} | {color(x.green, "20 passed")}
          </div>
        </div>
        <div className="set-sample-line">
          {color(x.blue, "❯ ")}
          {color(x.green, "git")} commit {color(x.yellow, "-m")}{" "}
          <i
            className={appearance.cursorBlink ? "blink" : undefined}
            data-cursor={appearance.cursorStyle}
            style={{ background: x.cursor ?? x.foreground }}
          />
        </div>
      </div>
    </aside>
  );
}
