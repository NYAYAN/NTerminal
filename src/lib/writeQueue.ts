/**
 * Sekme başına yazma sırası: aynı anda en fazla BİR yazma çağrısı yolda.
 *
 * ## Ölçülen hata
 *
 * Birkaç milisaniye arayla gönderilen tuşlar terminale yer değiştirmiş
 * ulaşabiliyordu (sayılar NOTLAR.md §2.13'te). Elle yazmada görünmüyordu;
 * metni harf harf çok hızlı yazan araçlarda (parola yöneticisi, metin
 * genişletici) ve art arda giden terminal yanıtlarında mümkündü.
 *
 * KÖK NEDEN: `invoke` çağrılarının birbirine göre sırası yok ve sıra İKİ yerde
 * bozuluyor. Çoğu Rust'ta: her çağrı ayrı bir görevde koşup oturumun yazma
 * kilidini bekliyor, önce gelen önce almayabiliyor. Azı daha önce, tarayıcının
 * istek katmanında: çağrılar uygulamaya zaten yer değiştirmiş varabiliyor.
 *
 * ## Neden burada, Rust'ta değil
 *
 * Rust'taki bir kuyruk ancak VARIŞ sırasını koruyabilirdi, o da bozuk. Çağrıya
 * numara verip Rust'ta dizmek ise hiç gelmeyen numara için süre sınırı
 * isterdi; tek bir kayıp numara sekmeyi yazılamaz yapardı. Burada sıra
 * kuruluştan geliyor: çağrı ancak öncekinin yanıtı dönünce çıkıyor.
 *
 * Yazma Rust'ta yine kendi iş parçacığında, `pty_kill` ile `pty_resize` sıraya
 * girmiyor. Program girdiyi okumazsa yalnızca o sekmenin sırası duruyor;
 * bekleyenler artık Rust'ta birer iş parçacığı da tutmuyor.
 *
 * ## Bekleyenler tek çağrıda, ama ayrı ayrı yazılıyor
 *
 * Yol doluyken gelenler birikiyor ve hepsi bir sonraki çağrıda DİZİ olarak
 * gidiyor. Yazma başına bir gidiş dönüş denendi: yavaş bir sayfada sık gelen
 * olaylar (fare hareketi, tekerlek) birikiyor, ardından basılan tuş programa
 * bir saniye sonra varıyordu. Tek metinde birleştirmek de denendi ve
 * bırakıldı: yazmanın sınırı programa anlam taşıyabiliyor.
 */

/** Rust'taki yazma komutları (`ipc.ts` veriyor). */
export interface WriteTransport {
  /** Hepsini verilen sırayla, her birini ayrı yazıyor. */
  text(id: string, data: string[]): Promise<void>;
  /** Yazıldıysa true; program tuşları tek tek okumuyorsa yazmadan false. */
  key(id: string, data: string): Promise<boolean>;
}

interface Job {
  kind: "text" | "key";
  data: string;
  resolve: (written: boolean) => void;
  reject: (reason: unknown) => void;
}

/**
 * Eşi olmayan emoji yarısı; metni harf harf yazan araçta emojinin iki yarısı
 * ayrı yazmalar olabiliyor. JSON'da taşınamıyor: Rust çağrının TAMAMINI
 * reddediyor, yanındaki metin de kaybolurdu.
 */
const LONE_HALF = /\p{Cs}/gu;

/**
 * Sıradaki çağrının yükü: arka arkaya bekleyen metinlerin hepsi ya da tek tuş.
 *
 * Esc'ten sonrası bir sonraki çağrıya kalıyor: hemen ardından yazılan harfle
 * birlikte okunursa program Alt+harf görüyor.
 */
function takeNext(line: Job[]): Job[] {
  const joins = (prev: Job, next: Job) =>
    prev.kind === "text" && next.kind === "text" && !prev.data.endsWith("\x1b");
  let n = 1;
  while (n < line.length && joins(line[n - 1], line[n])) n += 1;
  return line.splice(0, n);
}

export class WriteQueue {
  /** Yolda çağrısı olan sekmeler; değeri, arkasında bekleyenler. */
  private readonly lines = new Map<string, Job[]>();

  constructor(private readonly transport: WriteTransport) {}

  async text(id: string, data: string): Promise<void> {
    await this.push(id, "text", data);
  }

  key(id: string, data: string): Promise<boolean> {
    return this.push(id, "key", data);
  }

  /**
   * Sekmenin bekleyen yazmalarını bırakır; çağıranları hata alıyor. Oturum
   * kapanırken ve aynı kimlikle yenisi açılırken çağrılmalı.
   *
   * Yoldaki çağrı geri alınamıyor ama sırayı da tutmuyor: tıkanmış bir yazma
   * boru kapanana kadar dönmeyebilir, yeni oturum onu beklememeli.
   */
  drop(id: string): void {
    const waiting = this.lines.get(id) ?? [];
    this.lines.delete(id);
    for (const job of waiting) job.reject(new Error(`oturum kapandı: ${id}`));
  }

  private push(id: string, kind: Job["kind"], data: string): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const job: Job = { kind, data: data.replace(LONE_HALF, ""), resolve, reject };
      const line = this.lines.get(id);
      if (line) line.push(job);
      // Sırada kimse yok: aynı turda gidiyor, elle yazma gecikme ödemiyor.
      else void this.run(id, job);
    });
  }

  private async run(id: string, first: Job): Promise<void> {
    const line: Job[] = [];
    this.lines.set(id, line);
    let batch = [first];
    while (batch.length > 0) {
      await this.send(id, batch);
      // `drop` araya girdi: bu kimliğin sırası artık başkasının.
      if (this.lines.get(id) !== line) return;
      batch = takeNext(line);
    }
    this.lines.delete(id);
  }

  private async send(id: string, batch: Job[]): Promise<void> {
    const [first] = batch;
    try {
      let written = true;
      if (first.kind === "key") written = await this.transport.key(id, first.data);
      else await this.transport.text(id, batch.map((job) => job.data));
      for (const job of batch) job.resolve(written);
    } catch (reason) {
      for (const job of batch) job.reject(reason);
    }
  }
}
