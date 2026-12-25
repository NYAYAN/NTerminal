import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import "../styles/diffWindow.css";
import { nextChangeIndex, prevChangeIndex } from "../lib/diffView";
import { tp, useT } from "../lib/i18n";
import { api } from "../lib/ipc";
import { useSyntax } from "../lib/syntax";
import {
  countChanges,
  diffTexts,
  foldGap,
  splitLines,
  unchangedGaps,
  type Fold,
  type Gap,
} from "../lib/textDiff";
import { diffSyntaxVariables, getTheme } from "../lib/themes";
import { useStore } from "../store/useStore";
import type { DiffSides, GitChange } from "../types";
import { OneSide, SideBySide, Unified, type Caret, type PaneLabels, type PanesHandle } from "./DiffPanes";

/**
 * Açık dosyanın git farkı, görüntüleyicinin KENDİ alanında.
 *
 * İSTEK: "diff ilgili dosyada içerisinde göster olmalı, yeni pencere
 * açmamalı." Bölmeler fark penceresininkiler (`DiffPanes`); burada salt okunur:
 * düzenlemek için kalem dosyaya döndürüyor.
 *
 * Sağ taraf görüntüleyicinin elindeki metin, diskteki değil: yazılmamış
 * düzenleme de farkta görünüyor ve farka bakmak dosyayı kaydettirmiyor.
 *
 * Yan yana görünüm ancak iki sütun okunacak kadar genişse; darken tek sütun.
 */

/** Bu genişlikten (px) itibaren yan yana. */
export const SIDE_BY_SIDE_MIN = 900;

/** Katlamada bırakılan bağlam (4, 8, 16, sonra hepsi) — fark penceresiyle aynı. */
const CONTEXT = 4;
const FOLD_LEVELS = 3;

/** Görüntüleyicinin yazı ölçüsü (`.viewer-code`): geçişte harfler büyüyüp küçülmesin. */
const FONT_REM = 0.8846;

export interface FileDiffHandle {
  step(dir: "next" | "prev"): void;
}

/** Başlıkta gösterilecekler; başlık görüntüleyicinin. */
export interface FileDiffStatus {
  label: string;
  prev: boolean;
  next: boolean;
}

interface Props {
  /** Deponun kökü ve dosyanın ona göre yolu. */
  root: string;
  file: string;
  change: GitChange | null;
  /** Dosyanın şu anki metni (yazılmamış düzenleme dahil); ikili ya da kesilmişse `null`. */
  text: string | null;
  /** Değişince commit'teki hâl yeniden okunuyor (git durumu tazelendi). */
  version: unknown;
  onStatus: (status: FileDiffStatus | null) => void;
}

export const FileDiff = forwardRef<FileDiffHandle, Props>(function FileDiff(
  { root, file, change, text, version, onStatus },
  ref,
) {
  const t = useT();
  const theme = useStore((s) => s.settings.appearance.theme);
  const [sides, setSides] = useState<DiffSides | null>(null);
  const [failed, setFailed] = useState(false);
  const [wide, setWide] = useState(false);
  const [caret, setCaret] = useState<Caret>({ side: 2, line: 0 });
  const [levels, setLevels] = useState<ReadonlyMap<string, number>>(() => new Map());
  const box = useRef<HTMLDivElement>(null);
  const panes = useRef<PanesHandle>(null);

  const origPath = change?.origPath;
  const untracked = change?.status.trim() === "??";
  useEffect(() => {
    let stale = false;
    api
      .gitDiffSides(root, file, origPath, untracked)
      .then((next) => {
        if (stale) return;
        setSides(next);
        setFailed(false);
      })
      .catch(() => !stale && setFailed(true));
    return () => {
      stale = true;
    };
  }, [root, file, origPath, untracked, version]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWide(el.clientWidth >= SIDE_BY_SIDE_MIN);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const base = sides?.base ?? null;
  // Yarım megabayttan büyük dosyayı görüntüleyici kesiyor; fark penceresinin
  // okuması (4 MB) burada da geçerli.
  const current = text ?? (sides?.current && !sides.current.binary ? sides.current.text : null);
  const binary = !!base?.binary || !!sides?.current?.binary;

  const diff = useMemo(
    () =>
      base && !binary && current !== null
        ? diffTexts(base.text, current, { ignore: "none", highlight: "words" })
        : null,
    [base, binary, current],
  );
  /** Commit'te olmayan dosya: tamamı yeni. */
  const added = useMemo(
    () => (sides && !base && !binary && current !== null ? splitLines(current) : null),
    [sides, base, binary, current],
  );
  const changes = useMemo(() => diff?.changes ?? [], [diff]);
  const count = countChanges(changes);

  const { folds, foldGaps } = useMemo(() => {
    const out: Fold[] = [];
    const from: Gap[] = [];
    if (diff && count > 0) {
      for (const gap of unchangedGaps(changes, diff.lines1.length, diff.lines2.length)) {
        const level = levels.get(gapKey(gap)) ?? 0;
        const fold = level < FOLD_LEVELS ? foldGap(gap, CONTEXT * 2 ** level) : null;
        if (!fold) continue;
        out.push(fold);
        from.push(gap);
      }
    }
    return { folds: out, foldGaps: from };
  }, [diff, changes, count, levels]);

  const syntax1 = useSyntax(`${root}/${origPath ?? file}`, diff?.lines1 ?? null);
  const syntax2 = useSyntax(`${root}/${file}`, diff?.lines2 ?? added);

  // -------------------------------------------------------------- gezinme

  const goTo = (index: number) => {
    const line = changes[index].start2;
    setCaret({ side: 2, line });
    panes.current?.scrollToLine(2, line);
  };
  const next = nextChangeIndex(changes, caret.side, caret.line);
  const prev = prevChangeIndex(changes, caret.side, caret.line);
  useImperativeHandle(ref, () => ({
    step(dir) {
      const index = dir === "next" ? next : prev;
      if (index !== null) goTo(index);
    },
  }));

  // Açılınca ilk farka. Bölmeler bu çizimde kuruluyor; kaydırma sonraki karede.
  const jumped = useRef(false);
  useEffect(() => {
    if (jumped.current || !diff) return;
    jumped.current = true;
    if (changes.length === 0) return;
    const line = changes[0].start2;
    setCaret({ side: 2, line });
    const timer = window.setTimeout(() => panes.current?.scrollToLine(2, line), 0);
    return () => window.clearTimeout(timer);
  }, [diff, changes]);

  // Yan yana ↔ tek sütun: yeni bölmeler tepeden başlardı, bakılan satır yerinde kalsın.
  const caretRef = useRef(caret);
  caretRef.current = caret;
  useEffect(() => {
    const { side, line } = caretRef.current;
    const timer = window.setTimeout(() => panes.current?.scrollToLine(side, line), 0);
    return () => window.clearTimeout(timer);
  }, [wide]);

  const label = diff
    ? count > 0
      ? tp("diff.count", count)
      : t("diff.noDifferences")
    : added
      ? t("diff.contentAdded")
      : "";
  const hasPrev = prev !== null;
  const hasNext = next !== null;
  const report = useRef(onStatus);
  report.current = onStatus;
  useEffect(() => {
    report.current({ label, prev: hasPrev, next: hasNext });
  }, [label, hasPrev, hasNext]);
  useEffect(() => () => report.current(null), []);

  // ---------------------------------------------------------------- çizim

  /*
   * Kod renkleri fark zeminlerinin üstünde de okunsun (`diffSyntaxVariables`);
   * yalnızca bu alanda, ana pencerenin öteki renkleri değişmesin.
   */
  const syntaxColors = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(diffSyntaxVariables(getTheme(theme))).map(([key, color]) => [`--syn-${key}`, color]),
      ),
    [theme],
  );
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 13;
  // Tam piksel: satırlar mutlak konumlu ve bu sayıyla çarpılıyor.
  const lineHeight = Math.round(FONT_REM * rem * 1.55);
  const style = {
    ...syntaxColors,
    "--dw-font": "var(--mono-font)",
    "--dw-font-size": `${FONT_REM}rem`,
    "--dw-line-height": `${lineHeight}px`,
  } as CSSProperties;

  const labels: PaneLabels = { apply: "", append: "", fold: (n) => tp("git.unmodifiedLines", n) };
  const shared = {
    lineHeight,
    colorize: true,
    caret,
    onCaret: setCaret,
    labels,
  };
  const twoSided = diff && {
    ...shared,
    diff,
    folds,
    onFold: (k: number) => {
      const key = gapKey(foldGaps[k]);
      setLevels((old) => new Map(old).set(key, (old.get(key) ?? 0) + 1));
    },
    // Salt okunur: `»` yok.
    canApply: false,
    onApply: () => {},
    tokens1: syntax1?.tokens,
    tokens2: syntax2?.tokens,
  };

  let body: ReactNode;
  if (failed) body = <div className="pop-empty">{t("diff.loadFailed")}</div>;
  else if (!sides) body = <div className="pop-empty">{t("common.loading")}</div>;
  else if (binary) body = <div className="pop-empty">{t(base ? "diff.binaryDifferent" : "diff.contentAdded")}</div>;
  else if (twoSided && wide)
    body = <SideBySide ref={panes} {...twoSided} sync appendMode={false} onAppend={() => {}} />;
  else if (twoSided) body = <Unified ref={panes} {...twoSided} />;
  else if (added) body = <OneSide ref={panes} {...shared} lines={added} kind="ins" tokens={syntax2?.tokens} />;
  else body = <div className="pop-empty">{t("diff.missing")}</div>;

  return (
    <div className="dw viewer-diff" ref={box} style={style}>
      {body}
    </div>
  );
});

const gapKey = (g: Gap) => `${g.start1}:${g.end1}:${g.start2}:${g.end2}`;
