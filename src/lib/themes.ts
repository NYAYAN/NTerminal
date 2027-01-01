import type { ITheme } from "@xterm/xterm";

import { ensureContrast, filledColors, harmonizeTheme, luminance, mixColors } from "./contrast";
import type { MsgKey } from "./messages";

export interface TerminalTheme {
  id: string;
  /** Tema adi da ceviriden geliyor: "Koyu"/"Acik" gibi sifatlar dile bagli. */
  nameKey: MsgKey;
  /** Arayüzün de bu temaya uyması için gereken kabuk renkleri. */
  ui: {
    surface: string;
    surfaceAlt: string;
    border: string;
    text: string;
    textDim: string;
    accent: string;
  };
  xterm: ITheme;
}

export const THEMES: TerminalTheme[] = [
  {
    id: "nterminal-dark",
    nameKey: "theme.nterminalDark",
    ui: {
      surface: "#0d1117",
      surfaceAlt: "#161b22",
      border: "#232b36",
      text: "#e6edf3",
      textDim: "#8b949e",
      accent: "#58a6ff",
    },
    xterm: {
      background: "#0d1117",
      foreground: "#e6edf3",
      cursor: "#58a6ff",
      cursorAccent: "#0d1117",
      selectionBackground: "#264f78",
      black: "#484f58",
      red: "#ff7b72",
      green: "#3fb950",
      yellow: "#d29922",
      blue: "#58a6ff",
      magenta: "#bc8cff",
      cyan: "#39c5cf",
      white: "#b1bac4",
      brightBlack: "#6e7681",
      brightRed: "#ffa198",
      brightGreen: "#56d364",
      brightYellow: "#e3b341",
      brightBlue: "#79c0ff",
      brightMagenta: "#d2a8ff",
      brightCyan: "#56d4dd",
      brightWhite: "#f0f6fc",
    },
  },
  {
    id: "windows-terminal",
    nameKey: "theme.windowsTerminal",
    ui: {
      surface: "#0c0c0c",
      surfaceAlt: "#1a1a1a",
      border: "#2b2b2b",
      text: "#cccccc",
      textDim: "#8a8a8a",
      accent: "#3b78ff",
    },
    xterm: {
      background: "#0c0c0c",
      foreground: "#cccccc",
      cursor: "#ffffff",
      selectionBackground: "#264f78",
      black: "#0c0c0c",
      red: "#c50f1f",
      green: "#13a10e",
      yellow: "#c19c00",
      blue: "#0037da",
      magenta: "#881798",
      cyan: "#3a96dd",
      white: "#cccccc",
      brightBlack: "#767676",
      brightRed: "#e74856",
      brightGreen: "#16c60c",
      brightYellow: "#f9f1a5",
      brightBlue: "#3b78ff",
      brightMagenta: "#b4009e",
      brightCyan: "#61d6d6",
      brightWhite: "#f2f2f2",
    },
  },
  {
    id: "one-half-dark",
    nameKey: "theme.oneHalfDark",
    ui: {
      surface: "#282c34",
      surfaceAlt: "#31363f",
      border: "#3e444e",
      text: "#dcdfe4",
      textDim: "#9aa0aa",
      accent: "#61afef",
    },
    xterm: {
      background: "#282c34",
      foreground: "#dcdfe4",
      cursor: "#a3b3cc",
      selectionBackground: "#474e5d",
      black: "#282c34",
      red: "#e06c75",
      green: "#98c379",
      yellow: "#e5c07b",
      blue: "#61afef",
      magenta: "#c678dd",
      cyan: "#56b6c2",
      white: "#dcdfe4",
      brightBlack: "#5a6374",
      brightRed: "#e06c75",
      brightGreen: "#98c379",
      brightYellow: "#e5c07b",
      brightBlue: "#61afef",
      brightMagenta: "#c678dd",
      brightCyan: "#56b6c2",
      brightWhite: "#ffffff",
    },
  },
  {
    id: "solarized-light",
    nameKey: "theme.solarizedLight",
    ui: {
      surface: "#fdf6e3",
      surfaceAlt: "#eee8d5",
      border: "#d9d2c0",
      text: "#073642",
      textDim: "#657b83",
      accent: "#268bd2",
    },
    xterm: {
      background: "#fdf6e3",
      foreground: "#586e75",
      cursor: "#657b83",
      selectionBackground: "#eee8d5",
      black: "#073642",
      red: "#dc322f",
      green: "#859900",
      yellow: "#b58900",
      blue: "#268bd2",
      magenta: "#d33682",
      cyan: "#2aa198",
      white: "#eee8d5",
      brightBlack: "#002b36",
      brightRed: "#cb4b16",
      brightGreen: "#586e75",
      brightYellow: "#657b83",
      brightBlue: "#839496",
      brightMagenta: "#6c71c4",
      brightCyan: "#93a1a1",
      brightWhite: "#fdf6e3",
    },
  },
  /*
   * N-Terminal Koyu'nun açık eşi — "Sistemi izle"nin açık yarısı.
   *
   * Tek açık tema Solarized'dı ve onun kremsi zemini, sistemin açık görünümünün
   * beyaz pencereleri arasında yabancı duruyordu. Palet GitHub'ın açık
   * temasından (Koyu'nunki de GitHub'ın koyusundan); okunabilirlik yine
   * `harmonizeTheme`den geçiyor.
   */
  {
    id: "nterminal-light",
    nameKey: "theme.nterminalLight",
    ui: {
      surface: "#ffffff",
      surfaceAlt: "#f6f8fa",
      border: "#d0d7de",
      text: "#1f2328",
      textDim: "#59636e",
      accent: "#0969da",
    },
    xterm: {
      background: "#ffffff",
      foreground: "#1f2328",
      cursor: "#0969da",
      cursorAccent: "#ffffff",
      selectionBackground: "#c8e1ff",
      black: "#24292f",
      red: "#cf222e",
      green: "#116329",
      yellow: "#4d2d00",
      blue: "#0969da",
      magenta: "#8250df",
      cyan: "#1b7c83",
      white: "#6e7781",
      brightBlack: "#57606a",
      brightRed: "#a40e26",
      brightGreen: "#1a7f37",
      brightYellow: "#633c01",
      brightBlue: "#218bff",
      brightMagenta: "#a475f9",
      brightCyan: "#3192aa",
      brightWhite: "#8c959f",
    },
  },
];

/**
 * "Sistemi izle": bir tema değil, iki tema arasında seçim.
 *
 * Ayarda bu kimlik duruyor; çizen herkes `getTheme` üzerinden geçtiği için
 * çözümleme tek yerde. Sistemin görünümünü `App` izliyor ve değişince
 * `setSystemDark` ile buraya bildiriyor.
 */
export const SYSTEM_THEME = "system";

/** "Sistemi izle"nin iki yarısı; ayarlar penceresi örneğini de bunlardan çiziyor. */
export const SYSTEM_PAIR = { dark: "nterminal-dark", light: "nterminal-light" } as const;

let systemDark =
  typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)").matches : true;

/** Sistemin görünümü değişti (`App` içindeki dinleyici). */
export function setSystemDark(dark: boolean): void {
  systemDark = dark;
}

export function systemPrefersDark(): boolean {
  return systemDark;
}

/** Ayardaki tema kimliğinin ŞU AN çizilen temaya çözümü. */
export function resolveThemeId(id: string): string {
  if (id !== SYSTEM_THEME) return id;
  return systemDark ? SYSTEM_PAIR.dark : SYSTEM_PAIR.light;
}

/**
 * Tema açık mı? Zeminin parlaklığından — adından DEĞİL.
 *
 * Önceki kural `id.includes("light")`tı: "solarized-light" için doğru, ama
 * adında "light" geçmeyen her yeni açık tema koyu sayılıp arayüzün gölge ve
 * metin tonlarını ters çevirirdi.
 */
export function isLightTheme(theme: TerminalTheme): boolean {
  return luminance(theme.xterm.background ?? theme.ui.surface) > 0.4;
}

/**
 * Uyumlandirilmis temalar onbellegi. harmonizeTheme her renk icin karsitlik
 * hesabi yapiyor; tema her sekme olusturmada ve her ayar degisiminde
 * istendigi icin bir kez hesaplayip saklamak yeterli.
 */
const harmonized = new Map<string, TerminalTheme>();

export function getTheme(id: string): TerminalTheme {
  const resolved = resolveThemeId(id);
  const cached = harmonized.get(resolved);
  if (cached) return cached;

  const base = THEMES.find((t) => t.id === resolved) ?? THEMES[0];
  // Palet okunabilirlik guvencesinden geciyor: acik zeminli temalarda arka
  // planla karisan renkler (Solarized Light'ta brightWhite arka planin
  // aynisidir) koyulastiriliyor. Bkz. contrast.ts.
  const xterm = harmonizeTheme(base.xterm);
  /*
   * Genel bakış sütununun ÇERÇEVESİ terminal zeminiyle aynı — yani görünmez.
   *
   * BİLDİRİLEN HATA: "scroll'un hemen sağında beyaz çizgi var, o neden var".
   * Kaydırma çubuğunu 14px'ten 9px'e indirmenin tek yolu `overviewRuler.width`
   * vermek (bkz. TerminalSession'daki gerekçe) ve xterm sütunu çizerken
   * `_renderRulerOutline()` ile sol kenarına KOŞULSUZ 1px'lik dikey bir çizgi
   * atıyor. Yani çizgi bir hata değil, sütunu açmanın bedeliydi.
   *
   * Sütunu buraya bir "ayrı bölge" olarak göstermek istemiyoruz: orası
   * kaydırma çubuğunun kendisi ve arama işaretleri. Çerçeveyi zemine
   * eşitlemek onu görünmez yapıyor, işaretler ise kendi renklerinde kalıyor.
   */
  xterm.overviewRulerBorder = xterm.background ?? base.ui.surface;
  const fixed: TerminalTheme = { ...base, xterm };
  harmonized.set(base.id, fixed);
  return fixed;
}

/** Tema renklerini CSS değişkenlerine yazar; arayüz ve terminal aynı paleti kullanır. */
/**
 * Arayuz metni icin en az karsitlik.
 *
 * 4.5 = WCAG AA (normal boy metin). Durum renkleri hem metin hem dolgu olarak
 * kullaniliyor; metin olarak kullanildigi yer belirleyici oldugu icin sinir
 * oradan aliniyor.
 */
const MIN_UI_TEXT_CONTRAST = 4.5;

export function applyThemeToDocument(theme: TerminalTheme) {
  const root = document.documentElement;
  root.style.setProperty("--surface", theme.ui.surface);
  root.style.setProperty("--surface-alt", theme.ui.surfaceAlt);
  root.style.setProperty("--border", theme.ui.border);
  root.style.setProperty("--text", theme.ui.text);
  root.style.setProperty("--text-dim", theme.ui.textDim);
  root.style.setProperty("--term-bg", theme.xterm.background ?? theme.ui.surface);
  /*
   * Durum renkleri terminal paletinden geliyor ama ARAYUZ yuzeylerinde
   * kullaniliyor (kirmizi metinli "Sil" dugmesi, yesil "entegrasyon" rozeti).
   * Palet, terminal arka planina gore duzeltiliyor (harmonizeTheme); arayuz
   * yuzeyi ise baska bir renk. Olculen sonuc: Windows Terminal temasinda
   * kirmizi metin dugmesi 2.87 karsitlik - okunmuyordu.
   *
   * Burada ayni renkleri ARAYUZ yuzeyine gore de duzeltiyoruz. ensureContrast
   * rengi tonunu koruyarak yalnizca gerektigi kadar itiyor.
   */
  const surface = theme.ui.surfaceAlt;
  const ok = ensureContrast(theme.xterm.green ?? "#3fb950", surface, MIN_UI_TEXT_CONTRAST);
  const err = ensureContrast(theme.xterm.red ?? "#ff7b72", surface, MIN_UI_TEXT_CONTRAST);
  const accent = ensureContrast(theme.ui.accent, surface, MIN_UI_TEXT_CONTRAST);
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--ok", ok);
  root.style.setProperty("--err", err);
  /*
   * Ucuncu bir durum rengi: "dikkat", "yesil degil ama kirmizi da degil".
   *
   * Degisiklikler listesinde DEGISTIRILMIS dosyanin rengi (`.git-icon.mod`).
   * Yesil "yeni", kirmizi "gitti" demek; degisiklik ikisi de degil ve VS Code
   * ile GitHub bunu sariyla soyluyor. Uc durum uc renk: renk ancak
   * paylasilmadiginda bilgi tasiyor.
   *
   * NOT: `.statusbar .pill.warn` bu degiskeni KULLANMIYOR, `--err`i
   * kullaniyor. Orasi bilincli kirmizi (kullanicidan bir sey isteyen bir
   * eksik); buradaki sari "bilgi" tonu.
   */
  root.style.setProperty(
    "--warn",
    ensureContrast(theme.xterm.yellow ?? "#d29922", surface, MIN_UI_TEXT_CONTRAST),
  );
  /*
   * Dolgulu dugmelerin zemini ve metni: CSS karsitlik hesabi yapamiyor, biz
   * yapiyoruz (bkz. `filledColors`). Metin BEYAZ, zemin beyaza 4.5 karsitlik verecek
   * kadar koyulastirilmis vurgu; `--accent` / `--err` ise METIN ve gosterge olarak
   * yuzeyde kaliyor (acik, yuzeye gore duzeltilmis). Iki ayri renk: ayni renk hem
   * koyu yuzeyde metin olarak okunacak kadar acik hem beyaz yaziya zemin olacak kadar
   * koyu olamaz.
   */
  const accentFilled = filledColors(accent);
  const errFilled = filledColors(err);
  root.style.setProperty("--accent-solid", accentFilled.fill);
  root.style.setProperty("--accent-fg", accentFilled.text);
  root.style.setProperty("--accent-chip", accentFilled.chip);
  root.style.setProperty("--err-solid", errFilled.fill);
  root.style.setProperty("--err-fg", errFilled.text);

  /*
   * Komut satırının sözdizimi renkleri.
   *
   * Ayrı türetiliyorlar çünkü ayrı bir ZEMİN üzerindeler: kutunun arka planı
   * `--term-bg`, yukarıdaki `--ok`/`--err`/`--accent` ise arayüz yüzeyine
   * (`surfaceAlt`) göre düzeltilmiş. İki yüzey her temada aynı değil —
   * NTerminal Koyu'da terminal yüzeyden daha koyu, açık temalarda tersi
   * olabiliyor. Yüzeye göre düzeltilmiş bir rengi başka bir zeminde kullanmak
   * karşıtlık güvencesini sessizce kaybettirir.
   *
   * Renk seçimi terminal paletinden: kullanıcı zaten `ls` çıktısında bu
   * renkleri görüyor, komut satırı da aynı dili konuşsun.
   */
  const termBg = theme.xterm.background ?? theme.ui.surface;
  root.style.setProperty(
    "--tok-cmd",
    ensureContrast(theme.ui.accent, termBg, MIN_UI_TEXT_CONTRAST),
  );
  root.style.setProperty(
    "--tok-flag",
    ensureContrast(theme.xterm.green ?? "#3fb950", termBg, MIN_UI_TEXT_CONTRAST),
  );
  root.style.setProperty(
    "--tok-str",
    ensureContrast(theme.xterm.yellow ?? "#d29922", termBg, MIN_UI_TEXT_CONTRAST),
  );
  for (const [key, color] of Object.entries(syntaxVariables(theme))) {
    root.style.setProperty(`--syn-${key}`, color);
  }
  for (const [name, value] of Object.entries(compactColors(theme))) {
    root.style.setProperty(name, value);
  }
  root.dataset.theme = theme.id;
  // Açık temalarda arayüz metin/gölge tonlarının ters çevrilmesi gerekiyor.
  root.dataset.tone = isLightTheme(theme) ? "light" : "dark";
}

/**
 * Sıkı tasarımın renkleri (`compact.css`): yüzeyler, seçili satır ve onların
 * üstündeki yazılar.
 *
 * CSS'te sabit yüzdeyle karıştırılıyorlardı ve NTerminal temalarında okunuyorlardı;
 * ÖLÇÜLDÜ: Solarized Açık'ta soluk yazı 3.64'e, One Half Dark'ta seçili satırdaki
 * kırmızı 3.46'ya düşüyordu. Yazı hangi zemine geliyorsa (düz yüzey, üzerine gelinen
 * satır, seçili satır, basılı düğme) orada 4.5 burada sağlanıyor.
 */
export function compactColors(theme: TerminalTheme): Record<string, string> {
  const light = isLightTheme(theme);
  const { surface, surfaceAlt, text, textDim } = theme.ui;
  const accent = ensureContrast(theme.ui.accent, surfaceAlt, MIN_UI_TEXT_CONTRAST);
  const hovered = 7; // `global.css`teki `--hover`
  const pressed = 11;
  const selected = light ? 13 : 19;

  const side = light ? surfaceAlt : mixColors(surfaceAlt, surface, 55);
  const raised = light ? surface : mixColors(text, surfaceAlt, 2.5);
  const plain = [surface, side, raised, ...[side, raised].map((bg) => mixColors(text, bg, hovered))];
  const filled = [side, raised].flatMap((bg) => [
    mixColors(accent, bg, selected),
    mixColors(text, bg, pressed),
  ]);
  const readableOn = (color: string, backgrounds: string[]) =>
    backgrounds.reduce((c, bg) => ensureContrast(c, bg, MIN_UI_TEXT_CONTRAST), color);

  const out: Record<string, string> = {
    "--c-side": side,
    "--c-raised": raised,
    "--c-sel": `color-mix(in srgb, ${accent} ${selected}%, transparent)`,
    "--c-fill": `color-mix(in srgb, ${text} ${pressed}%, transparent)`,
  };
  const tones = {
    dim: light ? textDim : mixColors(text, textDim, 8),
    ok: theme.xterm.green ?? "#3fb950",
    // Açık temanın sarısı siyaha yakın (`#4d2d00`), renk olarak okunmuyor.
    warn: light ? "#d29922" : (theme.xterm.yellow ?? "#d29922"),
    err: theme.xterm.red ?? "#ff7b72",
    accent,
  };
  for (const [name, color] of Object.entries(tones)) {
    const base = readableOn(color, plain);
    out[`--c-${name}`] = base;
    out[`--c-sel-${name}`] = readableOn(base, filled);
  }
  return out;
}

/**
 * Kullanıcının seçtiği bir rengin (profil rengi, grup rengi) METİN olarak
 * okunabilir hâli.
 *
 * ÖLÇÜLEN HATA: kenar çubuğundaki kabuk rozeti ekranda hiç görünmüyordu.
 * Rozet çiziliyordu; rengi profilden geliyor ve Windows PowerShell profilinin
 * rengi `#0e4d92` — koyu lacivert. Koyu tema yüzeyinde karşıtlık 1.4:1, yani
 * 9px kalın bir metin için tümüyle okunmaz. Aynı sorun sekme çubuğundaki
 * rozette ve etkin sekmenin vurgu şeridinde de vardı.
 *
 * Renk bir DOLGU olarak sorun değil (rozet zemini %18 karışımla kullanıyor);
 * metin olarak sorun. `ensureContrast` tonu koruyup yalnızca gerektiği kadar
 * itiyor, yani "PowerShell mavisi" mavi kalıyor — sadece görünür oluyor.
 *
 * Tema uygulanırken yazılan `--accent` / `--ok` / `--err` de aynı hesaptan
 * geçiyor (yukarıda); bu, kullanıcının kendi seçtiği renkler için karşılığı.
 */
export function readableAccent(
  color: string | null | undefined,
  themeId: string,
): string | undefined {
  if (!color) return undefined;
  return ensureContrast(color, getTheme(themeId).ui.surfaceAlt, MIN_UI_TEXT_CONTRAST);
}

/** Renkli sözdizimi sınıfları (`syntaxScopes.ts`; kalın/eğik olanların rengi yok). */
export type SyntaxColorKey =
  | "comment"
  | "keyword"
  | "control"
  | "string"
  | "number"
  | "constant"
  | "function"
  | "type"
  | "variable"
  | "property"
  | "param"
  | "tag"
  | "attr"
  | "regexp"
  | "escape"
  | "decorator"
  | "operator"
  | "punct"
  | "heading"
  | "link"
  | "code"
  | "quote"
  | "inserted"
  | "deleted"
  | "changed"
  | "invalid";

/**
 * Kod renkleri — dosya görüntüleyicisinin sözdizimi renklendirmesi.
 *
 * İSTEK: "VS Code'da, IntelliJ'de, WebStorm'da nasıl oluyorsa öyle." Her tema
 * GELDİĞİ editör temasının renklerini taşıyor: N-Terminal Koyu/Açık GitHub'ın
 * temalarından (paletleri de oradan), One Half Dark, Atom'un One Dark'ından,
 * Solarized kendisinden, Windows Terminal (Campbell) VS Code'un varsayılan
 * koyusundan (Dark+). Kullanıcı bu temalarda kodu zaten bu renklerle görmüş.
 *
 * Verilmeyen tür bir yakınına düşüyor (`syntaxColors`): kontrol sözcükleri
 * anahtar sözcüğe, değişken düz metne, özellik değişkene... Listede olmayan
 * bir tema bütün renkleri terminal paletinden türetiyor.
 */
const SYNTAX: Record<string, Partial<Record<SyntaxColorKey, string>>> = {
  "nterminal-dark": {
    comment: "#8b949e",
    keyword: "#ff7b72",
    string: "#a5d6ff",
    number: "#79c0ff",
    constant: "#79c0ff",
    function: "#d2a8ff",
    type: "#ffa657",
    property: "#79c0ff",
    tag: "#7ee787",
    attr: "#79c0ff",
    escape: "#7ee787",
    heading: "#79c0ff",
    link: "#a5d6ff",
    code: "#79c0ff",
    quote: "#7ee787",
    inserted: "#7ee787",
    deleted: "#ffa198",
    changed: "#ffa657",
    invalid: "#ffa198",
  },
  "nterminal-light": {
    comment: "#6e7781",
    keyword: "#cf222e",
    string: "#0a3069",
    number: "#0550ae",
    constant: "#0550ae",
    function: "#8250df",
    type: "#953800",
    property: "#0550ae",
    tag: "#116329",
    attr: "#0550ae",
    escape: "#116329",
    heading: "#0550ae",
    link: "#0a3069",
    code: "#0550ae",
    quote: "#116329",
    inserted: "#116329",
    deleted: "#82071e",
    changed: "#953800",
    invalid: "#82071e",
  },
  "one-half-dark": {
    comment: "#7f848e",
    keyword: "#c678dd",
    string: "#98c379",
    number: "#d19a66",
    constant: "#d19a66",
    function: "#61afef",
    type: "#e5c07b",
    variable: "#e06c75",
    tag: "#e06c75",
    attr: "#d19a66",
    regexp: "#56b6c2",
    escape: "#56b6c2",
    operator: "#56b6c2",
    heading: "#e06c75",
    link: "#61afef",
    inserted: "#98c379",
    deleted: "#e06c75",
    changed: "#e5c07b",
    invalid: "#e06c75",
  },
  "solarized-light": {
    comment: "#93a1a1",
    keyword: "#859900",
    string: "#2aa198",
    number: "#d33682",
    constant: "#cb4b16",
    function: "#268bd2",
    type: "#b58900",
    property: "#268bd2",
    tag: "#268bd2",
    attr: "#b58900",
    regexp: "#dc322f",
    escape: "#cb4b16",
    decorator: "#cb4b16",
    heading: "#268bd2",
    link: "#6c71c4",
    inserted: "#859900",
    deleted: "#dc322f",
    changed: "#b58900",
    invalid: "#dc322f",
  },
  "windows-terminal": {
    comment: "#6a9955",
    keyword: "#569cd6",
    control: "#c586c0",
    string: "#ce9178",
    number: "#b5cea8",
    constant: "#4fc1ff",
    function: "#dcdcaa",
    type: "#4ec9b0",
    variable: "#9cdcfe",
    tag: "#569cd6",
    attr: "#9cdcfe",
    regexp: "#d16969",
    escape: "#d7ba7d",
    punct: "#808080",
    heading: "#569cd6",
    quote: "#6a9955",
    inserted: "#b5cea8",
    deleted: "#ce9178",
    changed: "#569cd6",
    invalid: "#f44747",
  },
};

/** Temanın kod renkleri, eksikler yakınlarından doldurulmuş. */
export function syntaxColors(theme: TerminalTheme): Record<SyntaxColorKey, string> {
  const x = theme.xterm;
  const own = SYNTAX[theme.id];
  // Listede olmayan tema: terminal paletinden, editörlerin genel düzeniyle.
  const base: Partial<Record<SyntaxColorKey, string>> = own ?? {
    comment: theme.ui.textDim,
    keyword: x.magenta,
    string: x.green,
    number: x.cyan,
    constant: x.cyan,
    function: x.blue,
    type: x.yellow,
    tag: x.red,
    attr: x.yellow,
  };
  const pick = (key: SyntaxColorKey, fallback: string): string => base[key] ?? fallback;
  const text = theme.ui.text;
  const keyword = pick("keyword", text);
  const string = pick("string", text);
  const constant = pick("constant", text);
  const comment = pick("comment", theme.ui.textDim);
  const variable = pick("variable", text);
  return {
    comment,
    keyword,
    control: pick("control", keyword),
    string,
    number: pick("number", constant),
    constant,
    function: pick("function", text),
    type: pick("type", text),
    variable,
    property: pick("property", variable),
    param: pick("param", variable),
    tag: pick("tag", keyword),
    attr: pick("attr", variable),
    regexp: pick("regexp", string),
    escape: pick("escape", constant),
    decorator: pick("decorator", pick("function", text)),
    operator: pick("operator", text),
    punct: pick("punct", theme.ui.textDim),
    heading: pick("heading", keyword),
    link: pick("link", string),
    code: pick("code", string),
    quote: pick("quote", comment),
    inserted: pick("inserted", x.green ?? text),
    deleted: pick("deleted", x.red ?? text),
    changed: pick("changed", x.yellow ?? text),
    invalid: pick("invalid", x.red ?? text),
  };
}

/**
 * `--syn-*` değişkenlerinin değerleri: kod renkleri görüntüleyicinin
 * zeminine (`--surface`, bkz. `.file-viewer-pane`) göre OKUNUR hâle
 * getirilmiş. Editör temaları kendi zeminleri için seçilmiş; bizim yüzeyimiz
 * her temada onların zemini değil; Solarized'ın yorum rengi `#93a1a1` ise
 * kendi zemininde (`#fdf6e3`) bile 2.48 karşıtlıkta.
 */
export function syntaxVariables(theme: TerminalTheme): Record<SyntaxColorKey, string> {
  const colors = syntaxColors(theme);
  const out = {} as Record<SyntaxColorKey, string>;
  for (const key of Object.keys(colors) as SyntaxColorKey[]) {
    out[key] = ensureContrast(colors[key], theme.ui.surface, MIN_UI_TEXT_CONTRAST);
  }
  return out;
}

/**
 * Fark penceresinin satır zeminleri (`diffWindow.css` › `.dw`): IntelliJ'in
 * Darcula ve Light fark renkleri, tonla seçiliyor. Kod renkleri bunların
 * ÜSTÜNDE de okunsun diye burada da duruyorlar; CSS'tekilerle aynı oldukları
 * `surfaceContrast.test.ts`te bağlı.
 */
export const DIFF_LINE_COLORS = {
  dark: { ins: "#294436", del: "#484a4a", mod: "#385570" },
  light: { ins: "#bee6be", del: "#d6d6d6", mod: "#c2d8f2" },
} as const;

/**
 * Fark zemininde kod renginin en az karşıtlığı.
 *
 * ÖLÇÜLDÜ: düz zemine göre okunur hâle getirilmiş renkler eklenen bloğun ve
 * değişen sözcüğün tam renkli zemininde 1.97'ye kadar düşüyordu (Windows
 * Terminal / Dark+'ta `#808080` ayraçlar, mavi "değişti" zemininde). 4.5
 * istemek renkleri ağartıyordu: GitHub Koyu'nun yorum grisi `#c4c9cd` oluyor,
 * düz metinle karşıtlığı 2.60'tan 1.41'e inip yorumun soluk duruşu
 * kayboluyordu (3:1'de 2.15). 3:1 (WCAG'ın büyük metin ve arayüz öğesi
 * sınırı) açık temalarda hiçbir rengi değiştirmiyor, koyularda hafifçe
 * açıyor; düz zeminde zaten 4.5 var.
 */
const MIN_DIFF_SYNTAX_CONTRAST = 3;

/**
 * Fark penceresinin `--syn-*` değerleri: düz zeminde 4.5 (`syntaxVariables`),
 * üç fark zemininin her birinde en az 3.
 *
 * Renk hep aynı YÖNE itiliyor — koyu tonda açığa, açık tonda koyuya — ve
 * zeminlerin hepsi o tonun tarafında; birine göre itmek ötekilerden de
 * uzaklaştırıyor. Sırayla üçüne göre itmek bu yüzden üçünü de sağlıyor.
 */
export function diffSyntaxVariables(theme: TerminalTheme): Record<SyntaxColorKey, string> {
  const base = syntaxVariables(theme);
  const backgrounds = Object.values(DIFF_LINE_COLORS[isLightTheme(theme) ? "light" : "dark"]);
  const out = {} as Record<SyntaxColorKey, string>;
  for (const key of Object.keys(base) as SyntaxColorKey[]) {
    out[key] = backgrounds.reduce((color, bg) => ensureContrast(color, bg, MIN_DIFF_SYNTAX_CONTRAST), base[key]);
  }
  return out;
}

/** Fark penceresinde tema uygulandıktan sonra: kod renkleri fark zeminlerine göre. */
export function applyDiffSyntaxToDocument(theme: TerminalTheme) {
  const root = document.documentElement;
  for (const [key, color] of Object.entries(diffSyntaxVariables(theme))) {
    root.style.setProperty(`--syn-${key}`, color);
  }
}
