import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Bir sekmeye giden yazmalar terminale ÇAĞRILDIKLARI sırayla varıyor.
 *
 * ÖLÇÜLEN HATA (NOTLAR.md §2.13): birkaç milisaniye arayla gönderilen tuşlar
 * yer değiştirebiliyordu. Her `invoke` ayrı bir görev; biri sonuçlanmadan
 * gönderilen ikincisi hem tarayıcının istek katmanında hem Rust'ta (her çağrı
 * başka bir iş parçacığında aynı kilidi bekliyor) ondan önce yazılabiliyor.
 *
 * Testler `api` üzerinden koşuyor, kuyruğun kendisi üzerinden değil: `ipc.ts`te
 * kuyruğu atlayan bir yazma da burada düşsün.
 */

type Args = Record<string, unknown>;

const h = vi.hoisted(() => ({
  invoke: null as null | ((command: string, args: Args) => Promise<unknown>),
}));

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {},
  invoke: (command: string, args: Args = {}) => h.invoke!(command, args),
}));

const { api } = await import("./ipc");

/** Tohumlu rastgele sayı (mulberry32): düşen koşu aynı biçimde tekrarlanıyor. */
function rastgele(tohum: number): () => number {
  let a = tohum;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Gerçek arka ucun söz verdiği kadarını yapan sahte arka uç.
 *
 * Sonucu gelmiş bir yazmadan sonra gönderilen hep ondan sonra yazılıyor; aynı
 * anda yolda olan ikisinin sırası ise BELİRSİZ. Süreler ölçülen aralıkta: tuş
 * birkaç ms'de yazılıyor, makine doluyken onlarca ms.
 */
class SahteArkaUc {
  /** Arayüzden çıkan çağrılar, çıkış sırasıyla; `veri` taşıdıkları yazmalar. */
  readonly cagrilar: { komut: string; id: string; veri?: string[] }[] = [];
  /** Program satır satır okuyor: `pty_write_key` yazmadan `false` dönüyor. */
  satirOkuyan = false;

  private readonly rnd: () => number;
  private readonly terminaller = new Map<string, string[]>();
  private readonly tikali = new Map<string, ((hata: string | null) => void)[]>();
  private readonly eskiler: ((hata: string | null) => void)[] = [];
  private readonly bozuk: string[] = [];

  constructor(tohum: number) {
    this.rnd = rastgele(tohum);
  }

  /** Terminale varan yazmalar, varış sırasıyla. */
  varan(id: string): string[] {
    return this.terminaller.get(id) ?? [];
  }

  /** Program girdiyi okumayı bırakıyor: yazma `oku` ya da `kill`e kadar dönmüyor. */
  tika(id: string) {
    this.tikali.set(id, []);
  }

  /** Program yeniden okuyor. */
  oku(id: string) {
    const bekleyen = this.tikali.get(id) ?? [];
    this.tikali.delete(id);
    for (const devam of bekleyen) devam(null);
  }

  /** Yerine yenisi açılan oturumda takılı kalan yazmalar şimdi dönüyor. */
  eskileriBitir() {
    for (const devam of this.eskiler.splice(0)) devam("boru kapandı");
  }

  /** Bu veriyi taşıyan yazma hatayla dönsün. */
  boz(veri: string) {
    this.bozuk.push(veri);
  }

  readonly invoke = async (komut: string, args: Args): Promise<unknown> => {
    const id = String(args.id ?? (args.spec as { id?: string } | undefined)?.id);
    const veri = args.data === undefined ? undefined : ([args.data].flat() as string[]);
    this.cagrilar.push({ komut, id, veri });
    // Yarım emoji JSON'da taşınamıyor: serde çağrının TAMAMINI reddediyor.
    if (veri?.some((parca) => /\p{Cs}/u.test(parca))) throw new Error("lone leading surrogate");
    switch (komut) {
      case "pty_write":
        await this.yaz(id, veri!);
        return null;
      case "pty_write_key":
        if (this.satirOkuyan) {
          await this.bekle();
          return false;
        }
        await this.yaz(id, veri!);
        return true;
      case "pty_kill": {
        // Boru kapanınca bekleyen yazma hatayla dönüyor (gerçekte 109 ve 232).
        const bekleyen = this.tikali.get(id) ?? [];
        this.tikali.delete(id);
        for (const devam of bekleyen) devam("boru kapandı");
        return true;
      }
      case "pty_spawn":
        // Yeni PTY: eskisinin tıkanması ona geçmiyor.
        this.eskiler.push(...(this.tikali.get(id) ?? []));
        this.tikali.delete(id);
        this.terminaller.set(id, []);
        await this.bekle();
        return { pid: 1 };
      default:
        return null;
    }
  };

  private bekle(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 1 + this.rnd() * 20));
  }

  private async yaz(id: string, veri: string[]) {
    // Yazma ucu komutun başında alınıyor: sonradan açılan oturuma yazmıyor.
    const terminal = this.terminaller.get(id) ?? [];
    this.terminaller.set(id, terminal);
    await this.bekle();
    for (const parca of veri) {
      if (this.bozuk.includes(parca)) throw new Error(`yazılamadı: ${parca}`);
      const bekleyen = this.tikali.get(id);
      if (bekleyen) {
        const hata = await new Promise<string | null>((resolve) => bekleyen.push(resolve));
        if (hata) throw new Error(hata);
      }
      terminal.push(parca);
    }
  }
}

let arkaUc: SahteArkaUc;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  arkaUc = new SahteArkaUc(1);
  h.invoke = arkaUc.invoke;
});

/** Yazmaların tamamı bitene kadar ilerletir. */
const bitir = () => vi.runAllTimersAsync();

afterEach(async () => {
  // `api`nin sırası modül düzeyinde: tıkalı kalan sekme sonraki teste geçerdi.
  for (const id of ["a", "b"]) arkaUc.oku(id);
  await bitir();
  vi.useRealTimers();
});

/** `00042;`: sabit genişlikte numaralı yazma. */
const numara = (i: number) => `${String(i).padStart(5, "0")};`;

/** Kendinden büyük bir numaranın ardından gelen yazma sayısı. */
function tersSira(akis: string): number {
  let enBuyuk = -1;
  let ters = 0;
  for (const m of akis.matchAll(/(\d+)/g)) {
    const n = Number(m[1]);
    if (n < enBuyuk) ters += 1;
    else enBuyuk = n;
  }
  return ters;
}

describe("sıra", () => {
  it("aynı anda gönderilen 1000 numaralı yazma sırayla varıyor", async () => {
    const giden = Array.from({ length: 1000 }, (_, i) => numara(i));
    for (const parca of giden) void api.ptyWrite("a", parca);
    await bitir();

    const akis = arkaUc.varan("a").join("");
    expect(tersSira(akis), "yeri değişen yazma sayısı").toBe(0);
    expect(akis).toBe(giden.join(""));
  });

  it("4 ms arayla gönderilen 300 numaralı yazma sırayla varıyor", async () => {
    const giden = Array.from({ length: 300 }, (_, i) => numara(i));
    for (const parca of giden) {
      void api.ptyWrite("a", parca);
      await vi.advanceTimersByTimeAsync(4);
    }
    await bitir();

    const akis = arkaUc.varan("a").join("");
    expect(tersSira(akis), "yeri değişen yazma sayısı").toBe(0);
    expect(akis).toBe(giden.join(""));
  });

  it("4 ms arayla gelen fare bildirimleri sırayla ve tek tek varıyor", async () => {
    const giden = Array.from({ length: 300 }, (_, i) => `\x1b[<35;${i + 1};7M`);
    for (const parca of giden) {
      void api.ptyWrite("a", parca);
      await vi.advanceTimersByTimeAsync(4);
    }
    await bitir();

    expect(arkaUc.varan("a")).toEqual(giden);
  });

  it("metin ile tuş (`pty_write_key`) birbirine göre de sırada", async () => {
    const giden = Array.from({ length: 200 }, (_, i) => numara(i));
    giden.forEach((parca, i) => {
      if (i % 3 === 0) void api.ptyWriteKey("a", parca);
      else void api.ptyWrite("a", parca);
    });
    await bitir();

    expect(arkaUc.varan("a").join("")).toBe(giden.join(""));
  });
});

describe("çağrıların biçimi", () => {
  it("sırada kimse yokken yazma bekletilmeden gidiyor", async () => {
    // Elle yazmanın yolu bu: tuş, basıldığı turda çıkmalı. `await` bilerek yok.
    void api.ptyWrite("a", "x");
    expect(arkaUc.cagrilar).toEqual([{ komut: "pty_write", id: "a", veri: ["x"] }]);

    // Öncekiler bitince sıra yine boş: ikinci tuş da bekletilmiyor.
    await bitir();
    void api.ptyWriteKey("a", "y");
    expect(arkaUc.cagrilar).toHaveLength(2);
    await bitir();
  });

  it("beklerken biriken yazmalar tek çağrıda, ayrı ayrı gidiyor", async () => {
    // Tek metinde birleşmiyorlar: yazmanın sınırı programa anlam taşıyabiliyor
    // (Esc ile `a` aynı yazmada Alt+A).
    const giden = [..."çok hızlı", "\r", "\x03", "\x7f", "\x1b[A", "\x1b[A", "\x1b[<35;4;7M"];
    for (const parca of giden) void api.ptyWrite("a", parca);
    await bitir();
    expect(arkaUc.varan("a")).toEqual(giden);
    expect(arkaUc.cagrilar).toHaveLength(2);
  });

  it("sık gelen olaylar birikmiyor, ardından basılan tuş onları beklemiyor", async () => {
    // Fare hareketi ve tekerlek, olay başına bir yazma. Her biri kendi gidiş
    // dönüşünü beklerken yavaş sayfada tuş bir saniye sonra varıyordu.
    for (let i = 0; i < 100; i++) {
      void api.ptyWrite("a", `\x1b[<35;${i + 1};7M`);
      await vi.advanceTimersByTimeAsync(4);
    }
    void api.ptyWrite("a", "k");
    // En çok iki çağrı: yoldaki ve kendisininki, ikisi de 21 ms'den kısa.
    await vi.advanceTimersByTimeAsync(42);
    expect(arkaUc.varan("a").at(-1)).toBe("k");
  });

  it("Esc'in ardından gelen bir sonraki çağrıya kalıyor", async () => {
    // Hemen ardından yazılıp birlikte okunursa program Alt+harf görüyor.
    for (const parca of ["x", "\x1b", ":", "w", "\r", "\x1b[A", "a"]) void api.ptyWrite("a", parca);
    await bitir();
    expect(arkaUc.cagrilar.map((c) => c.veri)).toEqual([
      ["x"],
      ["\x1b"],
      [":", "w", "\r", "\x1b[A", "a"],
    ]);
  });

  it("her tuş (`pty_write_key`) kendi çağrısında", async () => {
    // Programın tuş okuyup okumadığına Rust her tuşta yeniden bakıyor.
    void api.ptyWrite("a", "x");
    void api.ptyWrite("a", "y");
    void api.ptyWriteKey("a", " ");
    void api.ptyWriteKey("a", "\t");
    void api.ptyWrite("a", "z");
    await bitir();
    expect(arkaUc.cagrilar.map((c) => [c.komut, c.veri])).toEqual([
      ["pty_write", ["x"]],
      ["pty_write", ["y"]],
      ["pty_write_key", [" "]],
      ["pty_write_key", ["\t"]],
      ["pty_write", ["z"]],
    ]);
  });

  it("yarım emoji yanındaki metni götürmüyor", async () => {
    // Emojinin iki yarısı ayrı yazmalar olarak gelebiliyor. Yarısını taşıyan
    // çağrı bütünüyle reddediliyor: emojiden sonraki metin de kayboluyordu.
    for (const parca of ["a", "b", ..."😀".split(""), "c", "tam 😀"]) void api.ptyWrite("a", parca);
    await bitir();
    expect(arkaUc.varan("a").join("")).toBe("abctam 😀");
  });

  it("satır okuyan programa tuş gitmiyor, `false` dönüyor", async () => {
    arkaUc.satirOkuyan = true;
    void api.ptyWrite("a", "önce");
    const tus = api.ptyWriteKey("a", "\x1b[A");
    void api.ptyWrite("a", "sonra");
    await bitir();
    expect(await tus).toBe(false);
    expect(arkaUc.varan("a")).toEqual(["önce", "sonra"]);

    arkaUc.satirOkuyan = false;
    const ikinci = api.ptyWriteKey("a", "\x1b[A");
    await bitir();
    expect(await ikinci).toBe(true);
  });
});

describe("hata", () => {
  it("yazma hatası çağırana dönüyor, sonraki çağrı gidiyor", async () => {
    arkaUc.boz("b");
    const sonuc = Promise.allSettled([
      api.ptyWrite("a", "a"),
      api.ptyWrite("a", "b"),
      api.ptyWriteKey("a", " "),
    ]);
    await bitir();
    expect((await sonuc).map((s) => s.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
    expect(arkaUc.varan("a")).toEqual(["a", " "]);
  });

  it("aynı çağrıdaki yazmalardan biri düşerse hepsinin çağıranı öğreniyor", async () => {
    arkaUc.boz("c");
    const sonuc = Promise.allSettled(["a", "b", "c", "d"].map((p) => api.ptyWrite("a", p)));
    await bitir();
    expect((await sonuc).map((s) => s.status)).toEqual([
      "fulfilled",
      "rejected",
      "rejected",
      "rejected",
    ]);
  });
});

describe("tıkanma ve kapanış", () => {
  /** `a` tıkalı: ilk yazma yolda dönmüyor, `n` tanesi arkasında bekliyor. */
  function tikaliSekme(n: number) {
    arkaUc.tika("a");
    return Promise.allSettled(
      Array.from({ length: n + 1 }, (_, i) => api.ptyWrite("a", `\x1b[${i}~`)),
    );
  }

  const komutlar = (id: string) => arkaUc.cagrilar.filter((c) => c.id === id).map((c) => c.komut);

  it("tıkanan sekme ötekinin yazmasını bekletmiyor", async () => {
    void tikaliSekme(3);
    await vi.advanceTimersByTimeAsync(1000);
    expect(arkaUc.varan("a")).toEqual([]);

    const oteki = api.ptyWrite("b", "çalışıyor");
    await vi.advanceTimersByTimeAsync(50);
    await oteki;
    expect(arkaUc.varan("b")).toEqual(["çalışıyor"]);
  });

  it("tıkanan sekmenin yolda tek çağrısı var; program okuyunca gerisi sırayla gidiyor", async () => {
    // Her bekleyen çağrı Rust'ta bir iş parçacığı tutuyor ve tavanları ortak
    // (512): dolunca öteki sekmelerin yazması da duruyordu.
    const sonuc = tikaliSekme(600);
    await vi.advanceTimersByTimeAsync(1000);
    expect(komutlar("a")).toEqual(["pty_write"]);

    arkaUc.oku("a");
    await bitir();
    expect((await sonuc).every((s) => s.status === "fulfilled")).toBe(true);
    expect(arkaUc.varan("a")).toEqual(Array.from({ length: 601 }, (_, i) => `\x1b[${i}~`));
  });

  it("tıkalı sekmede boyutlandırma ve kapatma hemen gidiyor", async () => {
    void tikaliSekme(3);
    await vi.advanceTimersByTimeAsync(1000);
    void api.ptyResize("a", 80, 24);
    void api.ptyKill("a");
    expect(komutlar("a")).toEqual(["pty_write", "pty_resize", "pty_kill"]);
    await bitir();
  });

  it("kapanan sekmenin bekleyen yazmaları gönderilmiyor, çağıranlar hatayı alıyor", async () => {
    const sonuc = tikaliSekme(3);
    await vi.advanceTimersByTimeAsync(1000);
    await api.ptyKill("a");
    await bitir();
    expect((await sonuc).map((s) => s.status)).toEqual(Array(4).fill("rejected"));
    expect(komutlar("a")).toEqual(["pty_write", "pty_kill"]);

    // Geride sıra kalmadı: aynı kimliğe yazma yine bekletilmiyor.
    void api.ptyWrite("a", "x");
    expect(komutlar("a")).toEqual(["pty_write", "pty_kill", "pty_write"]);
    await bitir();
  });

  it("aynı kimlikle açılan yeni oturum eskisinin yazmalarını almıyor, beklemiyor", async () => {
    // `pty_spawn` aynı kimlikle açık oturumu Rust'ta da kapatıyor; bugün öncesinde
    // hep `ptyKill` geliyor, buradaki bırakma ona güvenmemek için.
    void tikaliSekme(3);
    await vi.advanceTimersByTimeAsync(1000);
    const acilis = api.ptySpawn({ id: "a" } as Parameters<typeof api.ptySpawn>[0], () => {});
    await vi.advanceTimersByTimeAsync(50);
    await acilis;

    void api.ptyWrite("a", "yeni");
    void api.ptyWrite("a", "\r");
    // Eskinin yoldaki yazması yenisininki SÜRERKEN dönüyor: eski sıra uyanıp
    // kalanını yeni kabuğa göndermemeli.
    arkaUc.eskileriBitir();
    await bitir();
    expect(arkaUc.varan("a")).toEqual(["yeni", "\r"]);
  });

  it("kabuk açılırken yazılanlar bırakılmıyor", async () => {
    // Terminalin yanıtı `pty_spawn` dönmeden de gelebiliyor: çıktı ondan önce
    // akmaya başlıyor.
    const acilis = api.ptySpawn({ id: "a" } as Parameters<typeof api.ptySpawn>[0], () => {});
    arkaUc.tika("a");
    const sonuc = Promise.allSettled([api.ptyWrite("a", "1"), api.ptyWrite("a", "2")]);
    await vi.advanceTimersByTimeAsync(50);
    await acilis;
    arkaUc.oku("a");
    await bitir();
    expect((await sonuc).map((s) => s.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(arkaUc.varan("a")).toEqual(["1", "2"]);
  });
});

describe("köprü", () => {
  it("yazma komutlarının hepsi sıradan geçiyor", () => {
    /*
     * Sırayı bir yazmanın atlaması yetiyor: yolda olanı geçebilir. Rust'taki
     * üçüncü yazma komutunun (`pty_write_bytes`) bugün çağıranı yok; bir gün
     * eklenirse doğrudan `invoke` ile değil, kuyruğun taşıyıcısı olarak girsin.
     */
    const kaynak = readFileSync(join(process.cwd(), "src/lib/ipc.ts"), "utf8");
    const tasiyici = kaynak.match(/new WriteQueue\(\{[\s\S]*?\n\}\);/)?.[0] ?? "";
    expect(tasiyici).toContain('"pty_write"');
    expect(tasiyici).toContain('"pty_write_key"');
    expect(kaynak.replace(tasiyici, "")).not.toMatch(/"pty_write/);
  });
});
