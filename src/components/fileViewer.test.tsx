// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "../lib/i18n";
import { api } from "../lib/ipc";
import { setPlatform } from "../lib/platform";
import { useStore } from "../store/useStore";
import type { FileText, GitChange, GitInfo } from "../types";
import { SIDE_BY_SIDE_MIN } from "./FileDiff";
import { FileViewer } from "./FileViewer";

/*
 * Dosya görüntüleyicisinde düzenlemek.
 *
 * İSTEK: "Dosyalar kısmından bir dosyayı açtığımda orada da düzenleme
 * yapabilmeliyim, orada kaydet butonu da yer almalı. Düzenle, geri al, ileri
 * al, kaydet gibi şeyler de olmalı." Ve: "kalem açık kapalı — kullanıcının da
 * anlaması gerek." En önemli güvence: kaydedilmemiş olan sessizce kaybolmuyor
 * ve dosya başka yerde kaydedildiyse üzerine yazılmıyor.
 */

const PATH = "/depo/src/a.ts";

function text(t: string, more: Partial<FileText> = {}): FileText {
  return { text: t, binary: false, truncated: false, size: t.length, ...more };
}

let disk: FileText | null = text("bir\niki\n");

beforeEach(() => {
  setLanguage("tr");
  setPlatform("windows");
  disk = text("bir\niki\n");
  vi.spyOn(api, "readTextFile").mockImplementation(async () => disk);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

const tool = (c: HTMLElement, name: string) => c.querySelector(`button[data-tool="${name}"]`) as HTMLButtonElement;
const editor = (c: HTMLElement) => c.querySelector(".viewer-editor") as HTMLTextAreaElement;
const type = (c: HTMLElement, value: string) => fireEvent.input(editor(c), { target: { value } });

describe("düzenle / geri al / ileri al / kaydet", () => {
  it("varsayılan salt okunur; kalem açınca vurgulu ve yazılabilir, kapatınca kaydedip kapanıyor", async () => {
    const write = vi.spyOn(api, "writeTextFile").mockResolvedValue(undefined);
    const { container } = render(<FileViewer path={PATH} />);
    await settle();
    expect(editor(container)).toBe(null);
    expect(container.querySelectorAll(".viewer-line")).toHaveLength(3);
    expect(tool(container, "edit").getAttribute("aria-pressed")).toBe("false");
    expect(tool(container, "edit").title).toBe("Düzenle");
    expect(tool(container, "undo").disabled).toBe(true);
    expect(tool(container, "redo").disabled).toBe(true);
    expect(tool(container, "save").disabled).toBe(true);

    fireEvent.click(tool(container, "edit"));
    await settle();
    expect(editor(container).value).toBe("bir\niki\n");
    expect(document.activeElement).toBe(editor(container));
    expect(tool(container, "edit").getAttribute("aria-pressed")).toBe("true");
    expect(tool(container, "edit").className).toContain("on");
    expect(tool(container, "edit").title).toBe("Düzenlemeyi kapat");
    expect(container.querySelector(".viewer-head.editing")).not.toBe(null);

    type(container, "bir\niki\nüç\n");
    await settle();
    expect(container.querySelector(".viewer-dirty")?.getAttribute("title")).toBe("Kaydedilmemiş değişiklikler var");
    expect(tool(container, "save").disabled).toBe(false);
    expect(write, "kayıt açık: kendiliğinden yazmıyor").not.toHaveBeenCalled();

    fireEvent.click(tool(container, "edit"));
    await settle();
    expect(editor(container)).toBe(null);
    expect(write).toHaveBeenCalledWith(PATH, "bir\niki\n", "bir\niki\nüç\n");
    expect(container.querySelector(".viewer-dirty")).toBe(null);
    // Okuma görünümü yazılanı gösteriyor.
    expect([...container.querySelectorAll(".viewer-text")].map((e) => e.textContent)).toEqual(["bir", "iki", "üç", " "]);
  });

  it("Kaydet düğmesi ve Ctrl+S yazıyor; ikinci kayıt bir öncekinin üzerine", async () => {
    const write = vi.spyOn(api, "writeTextFile").mockResolvedValue(undefined);
    const { container } = render(<FileViewer path={PATH} />);
    await settle();
    fireEvent.click(tool(container, "edit"));
    await settle();
    type(container, "BIR\niki\n");
    fireEvent.click(tool(container, "save"));
    await settle();
    expect(write).toHaveBeenLastCalledWith(PATH, "bir\niki\n", "BIR\niki\n");
    expect(tool(container, "save").disabled).toBe(true);

    type(container, "BIR\nIKI\n");
    fireEvent.keyDown(editor(container), { key: "s", code: "KeyS", ctrlKey: true });
    await settle();
    expect(write).toHaveBeenLastCalledWith(PATH, "BIR\niki\n", "BIR\nIKI\n");
  });

  it("geri al / ileri al: düğmeler ve Ctrl+Z / Ctrl+Y", async () => {
    vi.spyOn(api, "writeTextFile").mockResolvedValue(undefined);
    const { container } = render(<FileViewer path={PATH} />);
    await settle();
    fireEvent.click(tool(container, "edit"));
    await settle();
    type(container, "bir\niki\nx\n");
    await settle();
    expect(tool(container, "undo").title).toBe("Geri al (Ctrl+Z)");
    expect(tool(container, "redo").title).toBe("İleri al (Ctrl+Y)");
    expect(tool(container, "save").title).toBe("Kaydet (Ctrl+S)");

    fireEvent.click(tool(container, "undo"));
    await settle();
    expect(editor(container).value).toBe("bir\niki\n");
    expect(container.querySelector(".viewer-dirty"), "geri alınınca kaydedilecek bir şey yok").toBe(null);
    fireEvent.click(tool(container, "redo"));
    await settle();
    expect(editor(container).value).toBe("bir\niki\nx\n");

    fireEvent.keyDown(editor(container), { key: "z", code: "KeyZ", ctrlKey: true });
    await settle();
    expect(editor(container).value).toBe("bir\niki\n");
    fireEvent.keyDown(editor(container), { key: "y", code: "KeyY", ctrlKey: true });
    await settle();
    expect(editor(container).value).toBe("bir\niki\nx\n");
  });

  it("başka dosyaya geçerken ve kapanırken kaydedilmemiş olan yazılıyor", async () => {
    const write = vi.spyOn(api, "writeTextFile").mockResolvedValue(undefined);
    const { container, rerender, unmount } = render(<FileViewer path={PATH} />);
    await settle();
    fireEvent.click(tool(container, "edit"));
    await settle();
    type(container, "bir\n");
    rerender(<FileViewer path="/depo/b.ts" />);
    await settle();
    expect(write).toHaveBeenCalledWith(PATH, "bir\niki\n", "bir\n");
    expect(editor(container), "yeni dosya salt okunur açılıyor").toBe(null);

    fireEvent.click(tool(container, "edit"));
    await settle();
    type(container, "b\n");
    unmount();
    expect(write).toHaveBeenLastCalledWith("/depo/b.ts", "bir\niki\n", "b\n");
  });

  it("CRLF dosyada satır sonları korunuyor", async () => {
    disk = text("x\r\ny\r\n");
    const write = vi.spyOn(api, "writeTextFile").mockResolvedValue(undefined);
    const { container } = render(<FileViewer path={PATH} />);
    await settle();
    fireEvent.click(tool(container, "edit"));
    await settle();
    expect(editor(container).value).toBe("x\ny\n");
    type(container, "x\nyz\n");
    fireEvent.click(tool(container, "save"));
    await settle();
    expect(write).toHaveBeenCalledWith(PATH, "x\r\ny\r\n", "x\r\nyz\r\n");
  });

  it("kesilen, ikili ve satır sonları karışık dosyada kalem kapalı ve nedenini söylüyor", async () => {
    for (const f of [text("a\n", { truncated: true }), text("", { binary: true }), text("a\r\nb\n")]) {
      disk = f;
      const { container } = render(<FileViewer path={PATH} />);
      await settle();
      expect(tool(container, "edit").disabled).toBe(true);
      expect(tool(container, "edit").title).toContain("düzenlenemiyor");
      cleanup();
    }
  });
});

describe("dosya başka yerde kaydedildiyse", () => {
  it("üzerine yazmıyor; 'Benimkini kaydet' diskteki yeni hâlin üzerine yazıyor", async () => {
    const write = vi.spyOn(api, "writeTextFile").mockRejectedValueOnce("changed");
    const { container, getByText } = render(<FileViewer path={PATH} />);
    await settle();
    fireEvent.click(tool(container, "edit"));
    await settle();
    type(container, "benim\n");
    fireEvent.click(tool(container, "save"));
    await settle();
    expect(container.querySelector(".viewer-issue span")?.textContent).toBe(
      "Dosya diskte değişti; buradaki değişiklikleriniz kaydedilmedi",
    );
    expect(tool(container, "save").disabled, "seçilene kadar kayıt yok").toBe(true);
    fireEvent.keyDown(editor(container), { key: "s", code: "KeyS", ctrlKey: true });
    await settle();
    expect(write, "Ctrl+S de yazmıyor").toHaveBeenCalledTimes(1);

    disk = text("baska yerde\n");
    write.mockResolvedValue(undefined);
    fireEvent.click(getByText("Benimkini kaydet"));
    await settle();
    expect(write).toHaveBeenLastCalledWith(PATH, "baska yerde\n", "benim\n");
    expect(container.querySelector(".viewer-issue")).toBe(null);
  });

  it("'Diskteki hâli yükle' buradakini bırakıyor", async () => {
    vi.spyOn(api, "writeTextFile").mockRejectedValueOnce("changed");
    const { container, getByText } = render(<FileViewer path={PATH} />);
    await settle();
    fireEvent.click(tool(container, "edit"));
    await settle();
    type(container, "benim\n");
    fireEvent.click(tool(container, "save"));
    await settle();
    disk = text("baska yerde\n");
    fireEvent.click(getByText("Diskteki hâli yükle"));
    await settle();
    expect(container.querySelector(".viewer-issue")).toBe(null);
    expect(editor(container).value).toBe("baska yerde\n");
    expect(container.querySelector(".viewer-dirty")).toBe(null);
  });
});

/*
 * Aramadan gelinen satır.
 *
 * İçerik aramasından açılan dosya eşleşmenin satırına gidiyor ve eşleşme
 * işaretli duruyor. Konum Rust'tan TAM satırdaki UTF-16 sütunu olarak geliyor
 * (`search::LineHit.col`); görüntüleyici satırları aynı biçimde böldüğü için
 * işaret doğrudan `slice` ile kesiliyor.
 */
describe("aramadan gelinen satır", () => {
  const reveal = (line: number, col: number, len: number, seq = 1) => ({ line, col, len, seq });

  it("satır ve eşleşme işaretli", async () => {
    disk = text("bir\n  ğü foo\nüç\n");
    const { container } = render(<FileViewer path={PATH} reveal={reveal(2, 5, 3)} />);
    await settle();
    const hit = container.querySelectorAll(".viewer-line")[1];
    expect(hit.classList.contains("hit")).toBe(true);
    expect(hit.querySelector(".viewer-mark")?.textContent).toBe("foo");
    // Satırın kalanı kaybolmuyor.
    expect(hit.querySelector(".viewer-text")?.textContent).toBe("  ğü foo");
    expect(container.querySelectorAll(".viewer-line.hit")).toHaveLength(1);
  });

  it("dosya o arada kısaldıysa işaret satırı bozmuyor", async () => {
    disk = text("kisa\n");
    const { container } = render(<FileViewer path={PATH} reveal={reveal(1, 40, 3)} />);
    await settle();
    const line = container.querySelector(".viewer-line .viewer-text");
    expect(line?.textContent).toBe("kisa");
    expect(container.querySelector(".viewer-mark")).toBe(null);
  });

  it("gösterilen 512 KB'ın dışındaki satır SÖYLENİYOR", async () => {
    // Sessizce tepede kalmak "eşleşme burada değilmiş" sandırırdı.
    disk = text("a\nb\n", { truncated: true });
    const { container } = render(<FileViewer path={PATH} reveal={reveal(900, 0, 1)} />);
    await settle();
    const cuts = [...container.querySelectorAll(".viewer-cut")].map((el) => el.textContent);
    expect(cuts[0]).toBe("900. satır gösterilen ilk 512 KB'ın dışında kaldı");
  });

  it("düzenlerken eşleşme yazı alanında SEÇİLİYOR", async () => {
    // İşaret katmanı düzenlerken yok; seçim hem görünüyor hem üzerine yazılabiliyor.
    disk = text("bir\niki foo\n");
    const { container, rerender } = render(<FileViewer path={PATH} />);
    await settle();
    fireEvent.click(tool(container, "edit"));
    await settle();
    rerender(<FileViewer path={PATH} reveal={reveal(2, 4, 3)} />);
    await settle();
    const area = editor(container);
    expect(area.value.slice(area.selectionStart, area.selectionEnd)).toBe("foo");
  });

  it("dosyayı kapatan düğme yalnızca görüntüleyiciyi kapatıyor", async () => {
    const { container } = render(<FileViewer path={PATH} />);
    await settle();
    const close = container.querySelector<HTMLButtonElement>(".viewer-close")!;
    expect(close.title).toBe("Dosyayı kapat");
    useStore.setState({ ui: { ...useStore.getState().ui, treeOpen: true, viewerPath: PATH } });
    fireEvent.click(close);
    expect(useStore.getState().ui.viewerPath).toBe(null);
    expect(useStore.getState().ui.treeOpen).toBe(true);
  });
});

/*
 * İSTEK: "diff ilgili dosyada içerisinde göster olmalı, yeni pencere açmamalı."
 * Fark dosyanın yerinde açılıyor; yazılmamış düzenleme de farkta ve bakmak
 * dosyayı kaydettirmiyor.
 */
describe("farkları göster", () => {
  const CWD = "/depo/src";
  const initial = useStore.getState();
  const info = (changes: GitChange[], more: Partial<GitInfo> = {}): GitInfo => ({
    branch: "main",
    detached: false,
    ahead: 0,
    behind: 0,
    upstream: null,
    unborn: false,
    staged: 0,
    stashCount: 0,
    changes,
    root: "/depo",
    ...more,
  });
  const changed: GitChange = { status: " M", path: "src/a.ts" };
  let base: FileText | null = null;
  let stamp = 1;
  let sides: ReturnType<typeof vi.spyOn>;
  let write: ReturnType<typeof vi.spyOn>;
  let windowOpen: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    base = text("bir\nESKİ\n");
    stamp = 1;
    sides = vi.spyOn(api, "gitDiffSides").mockImplementation(async () => ({ base, current: disk, head: "abc" }));
    write = vi.spyOn(api, "writeTextFile").mockResolvedValue(undefined);
    windowOpen = vi.spyOn(api, "diffWindowOpen").mockResolvedValue(undefined);
    vi.spyOn(api, "statFile").mockImplementation(async () => ({ size: 1, modifiedMs: stamp }) as never);
    vi.spyOn(api, "gitInfo").mockImplementation(async () => info([changed]));
    vi.spyOn(api, "gitFingerprint").mockResolvedValue("x");
  });
  afterEach(() => {
    expect(windowOpen, "yeni pencere açılmamalı").not.toHaveBeenCalled();
    useStore.setState({ gitInfo: initial.gitInfo, ui: initial.ui });
  });

  async function show(git: GitInfo | null, path = PATH) {
    useStore.setState({ gitInfo: { [CWD]: git } });
    const { container } = render(<FileViewer path={path} root={CWD} />);
    await settle();
    return container;
  }
  const press = async (c: HTMLElement, name: string) => {
    fireEvent.click(tool(c, name));
    await settle();
  };
  const diffText = (c: HTMLElement) => [...c.querySelectorAll(".viewer-diff .dw-line")].map((e) => e.textContent?.trim());

  it("aynı alanda açılıp kapanıyor; başlıkta fark sayısı", async () => {
    const c = await show(info([changed]));
    expect(tool(c, "diff").title).toBe("Farkları göster");
    expect(tool(c, "diff").getAttribute("aria-pressed")).toBe("false");
    await press(c, "diff");
    expect(sides).toHaveBeenCalledWith("/depo", "src/a.ts", undefined, false);
    expect(c.querySelector(".viewer-body"), "dosyanın yerinde").toBe(null);
    expect(diffText(c)).toEqual(expect.arrayContaining(["ESKİ", "iki"]));
    expect(c.querySelector(".viewer-size")?.textContent).toBe("1 fark");
    expect(tool(c, "diff").getAttribute("aria-pressed")).toBe("true");
    expect(tool(c, "diff").title).toBe("Dosyaya dön");
    await press(c, "diff");
    expect(c.querySelector(".viewer-diff")).toBe(null);
    expect(c.querySelectorAll(".viewer-line")).toHaveLength(3);
    expect(tool(c, "diff-next")).toBe(null);
  });

  it("dar alanda tek sütun, genişte yan yana", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(SIDE_BY_SIDE_MIN - 1);
    let c = await show(info([changed]));
    await press(c, "diff");
    expect(c.querySelector(".dw-sbs")).toBe(null);
    expect(c.querySelector(".dw-unified")).not.toBe(null);
    cleanup();
    width.mockReturnValue(SIDE_BY_SIDE_MIN);
    c = await show(info([changed]));
    await press(c, "diff");
    expect(c.querySelector(".dw-sbs")).not.toBe(null);
  });

  it("Windows yolu da eşleşiyor", async () => {
    const c = await show(info([changed], { root: "C:/depo" }), "c:\\depo\\src\\a.ts");
    await press(c, "diff");
    expect(sides).toHaveBeenCalledWith("C:/depo", "src/a.ts", undefined, false);
  });

  it("commit'te olmayan dosyanın tamamı eklenmiş görünüyor", async () => {
    base = null;
    const c = await show(info([{ status: "??", path: "src/a.ts" }]));
    await press(c, "diff");
    expect(sides).toHaveBeenCalledWith("/depo", "src/a.ts", undefined, true);
    expect(c.querySelectorAll(".viewer-diff .dw-line.ins")).toHaveLength(3);
  });

  it("değişiklik yoksa ya da dosya depoda değilse soluk ve nedenini söylüyor", async () => {
    let c = await show(info([]));
    expect(tool(c, "diff").disabled).toBe(true);
    expect(tool(c, "diff").title).toBe("Bu dosyada değişiklik yok");
    cleanup();
    c = await show(null);
    expect(tool(c, "diff").disabled).toBe(true);
    expect(tool(c, "diff").title).toContain("git deposunda değil");
    cleanup();
    c = await show(info([changed]), "/baska/a.ts");
    expect(tool(c, "diff").disabled).toBe(true);
  });

  it("kesilmiş listede olmayan dosyaya 'değişmedi' demiyor", async () => {
    const c = await show(info([], { changeCount: 250 }));
    expect(tool(c, "diff").disabled).toBe(false);
  });

  it("yazılmamış düzenleme de farkta; dosya kaydedilmiyor, kalem dosyaya döndürüyor", async () => {
    const c = await show(info([]));
    await press(c, "edit");
    type(c, "bir\niki\nyeni\n");
    await settle();
    await press(c, "diff");
    expect(diffText(c)).toContain("yeni");
    expect(write).not.toHaveBeenCalled();
    expect(c.querySelector(".viewer-dirty")).not.toBe(null);
    expect(tool(c, "edit").getAttribute("aria-pressed"), "fark salt okunur").toBe("false");
    await press(c, "edit");
    expect(editor(c).value).toBe("bir\niki\nyeni\n");
    expect(write).not.toHaveBeenCalled();
  });

  it("fark açıkken Ctrl+S yazıyor, arama dosyaya döndürüyor", async () => {
    const c = await show(info([changed]));
    await press(c, "edit");
    type(c, "x\n");
    await settle();
    await press(c, "diff");
    fireEvent.keyDown(tool(c, "diff"), { key: "s", code: "KeyS", ctrlKey: true });
    await settle();
    expect(write).toHaveBeenCalledWith(PATH, "bir\niki\n", "x\n");
    fireEvent.keyDown(tool(c, "diff"), { key: "f", code: "KeyF", ctrlKey: true });
    await settle();
    expect(c.querySelector(".viewer-diff")).toBe(null);
    expect(c.querySelector(".viewer-find")).not.toBe(null);
  });

  it("dosya diskte değişince fark tazeleniyor", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const c = await show(info([changed]));
      await press(c, "diff");
      disk = text("bir\ndışarıdan\n");
      stamp = 2;
      act(() => void vi.advanceTimersByTime(1000));
      await settle();
      expect(diffText(c)).toContain("dışarıdan");
    } finally {
      vi.useRealTimers();
    }
  });
});
