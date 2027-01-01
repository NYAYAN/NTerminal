// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "../lib/i18n";
import { api } from "../lib/ipc";
import { useStore } from "../store/useStore";
import { TrustGate } from "./TrustGate";

/**
 * Depo güven kapısı penceresi.
 *
 * Bu pencere bir güvenlik kararını kullanıcıya veriyor: "bu deponun git ayarı
 * program çalıştırabilir, güveniyor musun?". Yanlış çalışırsa iki kötü son var —
 * ya karar hiç sorulmadan depo güvenilir sayılır (koruma yok), ya da "Güven ve
 * aç" dendiği hâlde arka uca ulaşmaz (kullanıcı güvendi ama git hâlâ kapalı).
 * O yüzden yalnızca çizimi değil, kararın arka uca DOĞRU gitmesini de test
 * ediyoruz.
 */

const ROOT = "C:/Users/x/depo";
const CWD = `${ROOT}/src`;

function resetUi() {
  const state = useStore.getState();
  useStore.setState({ ui: { ...state.ui, trustGate: null } });
}

function open(keys: string[] = ["core.fsmonitor"]) {
  const state = useStore.getState();
  useStore.setState({ ui: { ...state.ui, trustGate: { cwd: CWD, root: ROOT, keys } } });
}

beforeEach(() => {
  setLanguage("tr");
  resetUi();
  // Arka uca gerçekten gitmesin: çağrıyı gözlüyoruz, tazelemeyi etkisizliyoruz.
  vi.spyOn(api, "gitTrustRepo").mockResolvedValue(undefined);
  useStore.setState({ refreshGit: vi.fn(async () => {}) });
});

afterEach(() => {
  cleanup();
  resetUi();
  vi.restoreAllMocks();
});

describe("güven kapısı penceresi", () => {
  it("istek yokken hiçbir şey çizmiyor", () => {
    const { container } = render(<TrustGate />);
    expect(container.innerHTML).toBe("");
  });

  it("başlığı, gerekçeyi ve depo yolunu gösteriyor", async () => {
    render(<TrustGate />);
    open();
    await act(async () => {});

    expect(screen.getByText("Bu depoya güveniyor musunuz?")).toBeTruthy();
    expect(screen.getByText(ROOT)).toBeTruthy();
  });

  it("güvenli listede olmayan anahtarları listeliyor", async () => {
    const { container } = render(<TrustGate />);
    open(["core.fsmonitor", "filter.lfs.process"]);
    await act(async () => {});

    const pre = container.querySelector("pre.trust-keys");
    expect(pre).not.toBe(null);
    expect(pre!.textContent).toContain("core.fsmonitor");
    expect(pre!.textContent).toContain("filter.lfs.process");
  });

  it("ayar adı olmayan gerekçe kod olarak değil cümle olarak yazılıyor", async () => {
    const { container } = render(<TrustGate />);
    open(["!downloaded", "!unreadable", "core.fsmonitor"]);
    await act(async () => {});

    const lines = () => container.querySelector("pre.trust-keys")!.textContent!.split("\n");
    expect(lines()).toEqual([
      "Depo git ile klonlanmamış, internetten indirilmiş",
      "Git ayar dosyası okunamadı",
      "core.fsmonitor",
    ]);
    await act(async () => setLanguage("en"));
    expect(lines()[1]).toBe("The git config file could not be read");
  });

  it("güven kaydedilemezse sebebi söyleniyor", async () => {
    vi.spyOn(api, "gitTrustRepo").mockRejectedValue("disk dolu");
    const toast = vi.fn();
    useStore.setState({ toast });

    render(<TrustGate />);
    open();
    await act(async () => {});
    fireEvent.click(screen.getByText("Güven ve aç"));
    await act(async () => {});

    expect(toast).toHaveBeenCalledWith("disk dolu", "err");
    expect(useStore.getState().ui.trustGate).toBe(null);
  });

  it("anahtar yoksa gerekçe bölümü çizilmiyor", async () => {
    const { container } = render(<TrustGate />);
    open([]);
    await act(async () => {});

    expect(container.querySelector("pre.trust-keys")).toBe(null);
  });

  it("güvenli varsayılan: odak 'Güvenme' düğmesinde", async () => {
    render(<TrustGate />);
    open();
    await act(async () => {});
    expect((document.activeElement as HTMLElement)?.textContent).toBe("Güvenme");
  });

  it("'Güven ve aç' arka uca yazıyor, rozeti tazeliyor ve pencere kapanıyor", async () => {
    const trustRepo = vi.spyOn(api, "gitTrustRepo").mockResolvedValue(undefined);
    const refreshGit = vi.fn(async () => {});
    useStore.setState({ refreshGit });

    const { container } = render(<TrustGate />);
    open();
    await act(async () => {});

    fireEvent.click(screen.getByText("Güven ve aç"));
    await act(async () => {});

    expect(trustRepo).toHaveBeenCalledWith(CWD);
    expect(refreshGit).toHaveBeenCalledWith(CWD);
    expect(useStore.getState().ui.trustGate).toBe(null);
    expect(container.querySelector(".modal.trust-gate")).toBe(null);
  });

  it("'Güvenme' arka uca DOKUNMADAN pencereyi kapatıyor", async () => {
    const trustRepo = vi.spyOn(api, "gitTrustRepo").mockResolvedValue(undefined);

    render(<TrustGate />);
    open();
    await act(async () => {});

    fireEvent.click(screen.getByText("Güvenme"));
    await act(async () => {});

    expect(trustRepo).not.toHaveBeenCalled();
    expect(useStore.getState().ui.trustGate).toBe(null);
  });

  it("Esc pencereyi kapatıyor (güvenmeden)", async () => {
    const trustRepo = vi.spyOn(api, "gitTrustRepo").mockResolvedValue(undefined);

    render(<TrustGate />);
    open();
    await act(async () => {});

    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" });
    });

    expect(trustRepo).not.toHaveBeenCalled();
    expect(useStore.getState().ui.trustGate).toBe(null);
  });

  it("örtüye tıklamak kapatıyor, pencereye tıklamak kapatmıyor", async () => {
    const { container } = render(<TrustGate />);
    open();
    await act(async () => {});

    fireEvent.mouseDown(container.querySelector(".modal.trust-gate")!);
    await act(async () => {});
    expect(useStore.getState().ui.trustGate).not.toBe(null);

    fireEvent.mouseDown(container.querySelector(".overlay")!);
    await act(async () => {});
    expect(useStore.getState().ui.trustGate).toBe(null);
  });

  it("dil değişince metinler de değişiyor", async () => {
    render(<TrustGate />);
    open();
    await act(async () => {});
    expect(screen.getByText("Güven ve aç")).toBeTruthy();

    await act(async () => {
      setLanguage("en");
    });
    expect(screen.getByText("Trust and enable")).toBeTruthy();
    expect(screen.getByText("Don't trust")).toBeTruthy();
  });
});

/**
 * Odak pencerede kalıyor ve pencere ekran okuyucuya tanıtılıyor — `ConfirmDialog`
 * ile aynı risk: Tab arkadaki terminale kaçarsa oraya yazılan kabuğa gider.
 */
describe("odak ve erişilebilirlik", () => {
  it("dışarı kaçan odak 'Güvenme' düğmesine geri çekiliyor", async () => {
    const outside = document.createElement("textarea");
    document.body.appendChild(outside);
    render(<TrustGate />);
    open();
    await act(async () => {});
    expect(document.activeElement?.textContent).toBe("Güvenme");

    await act(async () => {
      outside.focus();
    });
    expect(document.activeElement?.textContent, "odak pencerenin dışına çıktı").toBe("Güvenme");
    outside.remove();
  });

  it("alertdialog başlık ve iletiye bağlı, modal", async () => {
    render(<TrustGate />);
    open();
    await act(async () => {});
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const byId = (attr: string) =>
      document.getElementById(dialog.getAttribute(attr)!)?.textContent;
    expect(byId("aria-labelledby")).toBe("Bu depoya güveniyor musunuz?");
    expect(byId("aria-describedby")).toBeTruthy();
  });
});
