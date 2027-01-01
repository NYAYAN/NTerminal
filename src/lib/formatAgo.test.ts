import { describe, expect, it } from "vitest";

import { formatAgo, formatClock, formatShortAgo, formatUptime } from "./format";

describe("geçen süre", () => {
  const simdi = new Date(2026, 10, 9, 23, 0, 0).getTime();
  const dk = 60_000;
  const sa = 60 * dk;
  const gun = 24 * sa;
  const once = (ms: number) => formatAgo(simdi - ms, simdi);

  it("birim süreye göre büyüyor ve aşağı yuvarlanıyor", () => {
    expect(once(0)).toBe("az önce");
    expect(once(59_000)).toBe("az önce");
    expect(once(dk)).toBe("1 dk önce");
    expect(once(59 * dk + 59_000)).toBe("59 dk önce");
    expect(once(sa)).toBe("1 sa önce");
    expect(once(2 * sa - 1)).toBe("1 sa önce");
    expect(once(23 * sa + 59 * dk)).toBe("23 sa önce");
    expect(once(gun)).toBe("1 gün önce");
    expect(once(29 * gun)).toBe("29 gün önce");
    expect(once(30 * gun)).toBe("1 ay önce");
    expect(once(364 * gun)).toBe("12 ay önce");
    expect(once(365 * gun)).toBe("1 yıl önce");
    expect(once(800 * gun)).toBe("2 yıl önce");
  });

  it("zaman yoksa boş, saat ileri kaydıysa (gelecekteki kayıt) 'az önce'", () => {
    expect(formatAgo(0, simdi)).toBe("");
    expect(formatAgo(simdi + 5 * dk, simdi)).toBe("az önce");
  });
});

it("çalışma süresi en çok iki birimle", () => {
  const dk = 60_000;
  const sureler = [0, 59_999, dk, 59 * dk, 134 * dk, 24 * 60 * dk, 77 * 60 * dk].map(formatUptime);
  expect(sureler).toEqual(["0 sn", "59 sn", "1 dk", "59 dk", "2 sa 14 dk", "1 g 0 sa", "3 g 5 sa"]);
  // Saat geri alınırsa eksi süre yazmasın.
  expect(formatUptime(-5000)).toBe("0 sn");
});

describe("formatShortAgo", () => {
  it("bir haftaya kadar kısa süre, eskisi tarih", () => {
    const simdi = new Date(2026, 11, 24, 12, 0).getTime();
    const once = (dakika: number) => formatShortAgo(simdi - dakika * 60_000, simdi);
    expect([0, 6, 180, 4 * 1440].map(once)).toEqual(["şimdi", "6 dk", "3 sa", "4 g"]);
    expect(once(24 * 1440)).toBe("30.11.26");
    expect(formatShortAgo(0, simdi)).toBe("");
  });
});

it("sayaç saniyeyi hep iki haneli yazıyor, saati yalnızca varsa", () => {
  expect([0, 7_900, 760_000, 8_048_000, 90_000_000].map(formatClock)).toEqual([
    "0:00",
    "0:07",
    "12:40",
    "2:14:08",
    "25:00:00",
  ]);
});
