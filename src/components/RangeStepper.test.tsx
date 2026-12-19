// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "../lib/i18n";
import { DEFERRED_COMMIT_MS, RangeStepper } from "./RangeStepper";

/**
 * [−] kaydırıcı [+].
 *
 * BİLDİRİLEN: arayüz yazı boyutu sürüklenirken uygulanınca ayarlar penceresi
 * imlecin altında küçülüyor ve kaydırıcı imleçten kaçıyordu. `deferred` iken
 * sürükleme bırakılınca, düğme adımları kısa bir duraksamadan sonra
 * uygulanmalı; ölçeklemeyen ayarlar ise anında.
 */

function Harness({
  initial,
  deferred,
  step,
  onCommit,
}: {
  initial: number;
  deferred?: boolean;
  step?: number;
  onCommit: (n: number) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <div className="field">
      <RangeStepper
        value={value}
        min={11}
        max={20}
        step={step}
        deferred={deferred}
        label={(n) => `Boyut (${n} px)`}
        fill={() => ({})}
        onCommit={(n) => {
          onCommit(n);
          setValue(n);
        }}
      />
    </div>
  );
}

const parts = (c: HTMLElement) => ({
  label: c.querySelector("label")!,
  range: c.querySelector<HTMLInputElement>('input[type="range"]')!,
  down: c.querySelector<HTMLButtonElement>('button[aria-label="Azalt"]')!,
  up: c.querySelector<HTMLButtonElement>('button[aria-label="Artır"]')!,
});

beforeEach(() => {
  setLanguage("tr");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RangeStepper", () => {
  it("anında kipinde kaydırıcı ve düğmeler değeri hemen uyguluyor", () => {
    const onCommit = vi.fn();
    const { container } = render(<Harness initial={14} onCommit={onCommit} />);
    const p = parts(container);

    fireEvent.change(p.range, { target: { value: "16" } });
    expect(onCommit).toHaveBeenLastCalledWith(16);

    fireEvent.click(p.up);
    expect(onCommit).toHaveBeenLastCalledWith(17);
    fireEvent.click(p.down);
    expect(onCommit).toHaveBeenLastCalledWith(16);
    expect(p.label.textContent).toBe("Boyut (16 px)");
  });

  it("ertelenmiş kipte sürüklerken uygulamıyor, bırakınca BİR kez uyguluyor", () => {
    const onCommit = vi.fn();
    const { container } = render(<Harness initial={14} deferred onCommit={onCommit} />);
    const p = parts(container);

    fireEvent.pointerDown(p.range);
    fireEvent.change(p.range, { target: { value: "13" } });
    fireEvent.change(p.range, { target: { value: "12" } });
    // Pencere ölçeklenmedi; yalnızca etiket ve kaydırıcı ilerledi.
    expect(onCommit).not.toHaveBeenCalled();
    expect(p.label.textContent).toBe("Boyut (12 px)");
    expect(p.range.value).toBe("12");

    fireEvent.pointerUp(p.range);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(12);
  });

  it("ertelenmiş kipte art arda düğme basışları tek uygulamada birleşiyor", () => {
    const onCommit = vi.fn();
    const { container } = render(<Harness initial={14} deferred onCommit={onCommit} />);
    const p = parts(container);

    fireEvent.click(p.down);
    fireEvent.click(p.down);
    fireEvent.click(p.down);
    expect(onCommit).not.toHaveBeenCalled();
    expect(p.label.textContent).toBe("Boyut (11 px)");

    act(() => {
      vi.advanceTimersByTime(DEFERRED_COMMIT_MS - 1);
    });
    expect(onCommit).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(11);
  });

  it("uçlarda düğme kapanıyor ve sınır aşılmıyor", () => {
    const onCommit = vi.fn();
    const { container } = render(<Harness initial={20} onCommit={onCommit} />);
    const p = parts(container);
    expect(p.up.disabled).toBe(true);
    expect(p.down.disabled).toBe(false);
    fireEvent.click(p.up);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("kesirli adımda kayan nokta artığı bırakmıyor", () => {
    const onCommit = vi.fn();
    const { container } = render(
      <Harness initial={12.1} step={0.05} onCommit={onCommit} />,
    );
    fireEvent.click(parts(container).up);
    expect(onCommit).toHaveBeenLastCalledWith(12.15);
  });
});
