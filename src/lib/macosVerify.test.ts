import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

/**
 * CI'ın macOS işindeki paket doğrulaması (`scripts/macos-verify.mjs`).
 *
 * Betik Apple araçlarının (codesign, lipo, otool, hdiutil) çıktısını okuyor;
 * araçlar yalnızca macOS'ta var. Burada denetimler araçsız, örnek çıktılarla
 * sınanıyor ve her "düşüyor" testi paketi indiren kullanıcının ekranında
 * görülecek bir bozukluğun çıktısı: hep "tamam" diyen bir denetim hiçbir
 * şeyi denetlemez. Aynı kanıtı gerçek araçlarla CI'daki negatif kontrol
 * veriyor (`--negatif-kontrol`: mührü bozulan kopya yakalanmalı).
 */
const ROOT = process.cwd();
const SCRIPT = join(ROOT, "scripts/macos-verify.mjs");
const BUNDLE = "src-tauri/target/universal-apple-darwin/release/bundle";

type Problems = string[];
interface MacosVerify {
  checkTarListing(lines: string[], appName: string): Problems;
  checkCodesignDetails(text: string, options: { identifier: string; arch: string }): Problems;
  checkArchs(text: string): Problems;
  checkSlice(arch: string, loadCommands: string, linkedLibraries: string, minimumSystemVersion: string): Problems;
  checkInfoPlist(info: Record<string, unknown>, expected: typeof EXPECTED): Problems;
  verifyUpdaterSignature(data: Buffer, sigText: string, pubKeyB64: string, version?: string): Problems;
}

const CONFIG = JSON.parse(readFileSync(join(ROOT, "src-tauri/tauri.conf.json"), "utf8")) as {
  productName: string;
  identifier: string;
  version: string;
  bundle: { macOS: { minimumSystemVersion: string } };
  plugins: { updater: { pubkey: string } };
};
const APP = `${CONFIG.productName}.app`;
const EXPECTED = {
  identifier: CONFIG.identifier,
  version: CONFIG.version,
  minimumSystemVersion: CONFIG.bundle.macOS.minimumSystemVersion,
};

let v: MacosVerify;
beforeAll(async () => {
  // Betiğin tip bildirimi yok; yol bir değişkenden geldiği için tsc onu
  // çözmeye kalkmıyor. Betik yalnızca doğrudan çalıştırılınca denetime
  // başlıyor, içe aktarmak yan etkisiz.
  v = (await import(/* @vite-ignore */ pathToFileURL(SCRIPT).href)) as MacosVerify;
});

describe("güncelleme arşivi", () => {
  // v0.4.16'nın arşivindeki dokuz kayıt (ölçüldü: 4 dosya, 5 klasör).
  const GOOD = [
    `${APP}/`,
    `${APP}/Contents/`,
    `${APP}/Contents/Info.plist`,
    `${APP}/Contents/MacOS/`,
    `${APP}/Contents/MacOS/nterminal`,
    `${APP}/Contents/Resources/`,
    `${APP}/Contents/Resources/icon.icns`,
    `${APP}/Contents/_CodeSignature/`,
    `${APP}/Contents/_CodeSignature/CodeResources`,
  ];

  it("tek köklü arşiv geçiyor", () => {
    expect(v.checkTarListing(GOOD, APP)).toEqual([]);
  });

  it("`./` önekli arşiv düşüyor", () => {
    // tauri-plugin-updater her yolun İLK bileşenini atıp kalanı kurulu
    // .app'in yerine koyuyor: "." atılınca yeni .app kurulu uygulamanın
    // İÇİNE açılır ve güncelleme uygulamayı bozar.
    const problems = v.checkTarListing(GOOD.map((line) => `./${line}`), APP);
    expect(problems).toHaveLength(GOOD.length);
    expect(problems[0]).toMatch(/uygunsuz yol/);
  });

  it("AppleDouble (`._`) kaydı düşüyor", () => {
    // macOS'un tar'ı genişletilmiş özellikleri `._x` kaydı olarak ekliyor;
    // açılınca paketin içine düşüp kaynak mührünü bozuyor.
    expect(v.checkTarListing([...GOOD, `${APP}/Contents/._Info.plist`], APP)).toEqual([
      `arsivde AppleDouble kaydi: ${APP}/Contents/._Info.plist`,
    ]);
  });

  it("ikinci kök ve boş arşiv düşüyor", () => {
    expect(v.checkTarListing([...GOOD, "__MACOSX/"], APP)).toEqual([`arsivde ${APP} disinda kok kayit: __MACOSX/`]);
    expect(v.checkTarListing(["", "  "], APP)).toEqual(["guncelleme arsivi bos"]);
  });
});

describe("kod imzası", () => {
  // `codesign -dvvv -a <dilim>` biçimi; denetimin okuduğu değerler
  // v0.4.16'nın imzasından (Windows'ta ikiliden çözüldü: kimlik, bayraklar
  // 0x10002, sayfa boyutu, kaynak kuralları). Boyutlar ve sayılar temsilî.
  const signed = (pageSize: number, hashes: number) =>
    [
      `Executable=/Users/runner/work/NTerminal/NTerminal/${BUNDLE}/macos/${APP}/Contents/MacOS/nterminal`,
      `Identifier=${CONFIG.identifier}`,
      "Format=app bundle with Mach-O universal (x86_64 arm64)",
      `CodeDirectory v=20500 size=${hashes * 32 + 600} flags=0x10002(adhoc,runtime) hashes=${hashes}+3 location=embedded`,
      "Hash type=sha256 size=32",
      `Page size=${pageSize}`,
      "Signature=adhoc",
      "Info.plist entries=15",
      "TeamIdentifier=not set",
      "Runtime Version=26.5.0",
      "Sealed Resources version=2 rules=13 files=1",
      "Internal requirements count=0 size=12",
    ].join("\n");

  it("ad-hoc mühürlü paket iki dilimde de geçiyor", () => {
    expect(v.checkCodesignDetails(signed(4096, 1938), { identifier: CONFIG.identifier, arch: "x86_64" })).toEqual([]);
    expect(v.checkCodesignDetails(signed(16384, 443), { identifier: CONFIG.identifier, arch: "arm64" })).toEqual([]);
  });

  it("eski 'hasarlı' paketin imzası düşüyor", () => {
    // İlk üç değer docs/gelistirme.md'deki ölçümden (macOS 27, `codesign
    // -dvv`); gerisi codesign'ın yalnızca bağlayıcı imzalı ikili için
    // yazdığı biçim. Bu paket macOS'ta "hasarlı, Çöp'e taşıyın" diyordu ve
    // "Yine de Aç" HİÇ çıkmıyordu. `Signature=adhoc` onda da var: tek başına
    // ona bakan bir denetim bu paketi geçirirdi.
    const old = [
      "Executable=/Applications/N-Terminal.app/Contents/MacOS/nterminal",
      "Identifier=nterminal-9bd84406411f3fc4",
      "Format=app bundle with Mach-O universal (x86_64 arm64)",
      "CodeDirectory v=20400 size=15350 flags=0x20002(adhoc,linker-signed) hashes=476+0 location=embedded",
      "Hash type=sha256 size=32",
      "Page size=16384",
      "Signature=adhoc",
      "Info.plist=not bound",
      "TeamIdentifier=not set",
      "Sealed Resources=none",
      "Internal requirements=none",
    ].join("\n");
    expect(v.checkCodesignDetails(old, { identifier: CONFIG.identifier, arch: "arm64" })).toEqual([
      `arm64: imza kimligi nterminal-9bd84406411f3fc4, beklenen ${CONFIG.identifier}`,
      'arm64: yalnizca baglayici imzasi (linker-signed): kaynaklar muhursuz, macOS paketi "hasarli" der',
      "arm64: kaynaklar muhurlu degil (Sealed Resources=none)",
      "arm64: Info.plist imzaya bagli degil (Info.plist=not bound)",
    ]);
  });

  it("Developer ID imzası da düşüyor: beklenti bilerek ad-hoc", () => {
    // Ücretli Apple kimliğine geçildiğinde bu denetim kendiliğinden geçmesin;
    // beklentiyi (Team ID, Authority) o gün bilerek güncellemek gerekiyor.
    const developerId = signed(16384, 443)
      .replace("Signature=adhoc", "Authority=Developer ID Application: Ornek (ABCDE12345)")
      .replace("TeamIdentifier=not set", "TeamIdentifier=ABCDE12345")
      .replace("flags=0x10002(adhoc,runtime)", "flags=0x10000(runtime)");
    expect(v.checkCodesignDetails(developerId, { identifier: CONFIG.identifier, arch: "arm64" })).toEqual([
      "arm64: imza ad-hoc degil (Signature=yok)",
      "arm64: ad-hoc imzada takim kimligi beklenmiyordu (TeamIdentifier=ABCDE12345)",
    ]);
  });
});

describe("ikili", () => {
  // `otool -arch arm64 -l` çıktısından üç yükleme komutu: v0.4.16'da minos
  // 11.0, SDK 26.5 (iki dilimde de ölçüldü). LC_SOURCE_VERSION'daki
  // `version` satırı en düşük sürüm sanılmamalı.
  const loadCommands = (minos: string, arch = "arm64") =>
    [
      `/Users/runner/work/NTerminal/NTerminal/${BUNDLE}/macos/${APP}/Contents/MacOS/nterminal (architecture ${arch}):`,
      "Load command 0",
      "      cmd LC_SEGMENT_64",
      "  cmdsize 72",
      "  segname __PAGEZERO",
      "Load command 9",
      "      cmd LC_BUILD_VERSION",
      "  cmdsize 32",
      " platform 1",
      `    minos ${minos}`,
      "      sdk 26.5",
      "   ntools 1",
      "     tool 3",
      "  version 1230.1",
      "Load command 10",
      "      cmd LC_SOURCE_VERSION",
      "  cmdsize 16",
      "  version 0.0",
    ].join("\n");
  // `otool -arch arm64 -L`, kısaltılmış (v0.4.16'da 18 kütüphane, hepsi sistemin).
  const LIBRARIES = [
    `/Users/runner/work/NTerminal/NTerminal/${BUNDLE}/macos/${APP}/Contents/MacOS/nterminal (architecture arm64):`,
    "\t/System/Library/Frameworks/WebKit.framework/Versions/A/WebKit (compatibility version 1.0.0, current version 621.1.15)",
    "\t/System/Library/Frameworks/UniformTypeIdentifiers.framework/Versions/A/UniformTypeIdentifiers (compatibility version 1.0.0, current version 709.0.0)",
    "\t/usr/lib/libobjc.A.dylib (compatibility version 1.0.0, current version 228.0.0)",
    "\t/usr/lib/libSystem.B.dylib (compatibility version 1.0.0, current version 1351.0.0)",
  ].join("\n");

  it("iki dilim, tutarlı en düşük sürüm ve sistem kütüphaneleri geçiyor", () => {
    expect(v.checkArchs("x86_64 arm64\n")).toEqual([]);
    expect(v.checkSlice("arm64", loadCommands("11.0"), LIBRARIES, "11.0")).toEqual([]);
    // Info.plist'ten ESKİ sürüm zararsız: macOS uygulamayı Info.plist'e göre
    // açıyor (MACOSX_DEPLOYMENT_TARGET yoksa rustc x86_64'e 10.12 yazıyor).
    expect(v.checkSlice("x86_64", loadCommands("10.15", "x86_64"), LIBRARIES, "11.0")).toEqual([]);
  });

  it("tek mimarili ikili düşüyor", () => {
    // macos-latest yalnızca Apple Silicon; `--target universal-apple-darwin`
    // düşerse paket Intel Mac'te "bu Mac'te desteklenmiyor" diyerek açılmıyor.
    expect(v.checkArchs("arm64\n")).toEqual(['ikilinin dilimleri "arm64", beklenen "arm64 x86_64"']);
  });

  it("Info.plist'ten yeni en düşük sürüm düşüyor", () => {
    // MACOSX_DEPLOYMENT_TARGET yükselip tauri.conf.json'daki
    // minimumSystemVersion kalırsa uygulama aradaki macOS'a kuruluyor ama
    // açılışta düşüyor. v0.4.16'dan beri ikili UniformTypeIdentifiers'a
    // (macOS 11+) bağlı olduğu için 11.0'ın altına da inilemiyor.
    expect(v.checkSlice("arm64", loadCommands("12.0"), LIBRARIES, "11.0")).toEqual([
      "arm64: dilimin en dusuk macOS'u 12.0, Info.plist 11.0 diyor: aradaki surumlerde uygulama kuruluyor ama acilista dusuyor",
    ]);
    expect(v.checkSlice("arm64", loadCommands("11.0").replace("LC_BUILD_VERSION", "LC_UUID"), LIBRARIES, "11.0")).toEqual([
      "arm64: en dusuk macOS surumu okunamadi (LC_BUILD_VERSION yok)",
    ]);
  });

  it("pakette olmayan kütüphaneye bağlanmak düşüyor", () => {
    // CI'daki Mac'te Homebrew var; ikili oradaki OpenSSL'e bağlanırsa orada
    // çalışır, kullanıcının Mac'inde açılışta "Library not loaded" ile düşer.
    const leaked = `${LIBRARIES}\n\t/opt/homebrew/opt/openssl@3/lib/libssl.3.dylib (compatibility version 3.0.0, current version 3.0.0)\n\t@rpath/libnterminal.dylib (compatibility version 0.0.0, current version 0.0.0)`;
    expect(v.checkSlice("arm64", loadCommands("11.0"), leaked, "11.0")).toEqual([
      "arm64: pakette olmayan kutuphaneye bagli: /opt/homebrew/opt/openssl@3/lib/libssl.3.dylib, @rpath/libnterminal.dylib",
    ]);
  });

  it("Info.plist tauri.conf.json'la aynı olmalı", () => {
    const info = {
      CFBundleIdentifier: EXPECTED.identifier,
      CFBundleShortVersionString: EXPECTED.version,
      LSMinimumSystemVersion: EXPECTED.minimumSystemVersion,
    };
    expect(v.checkInfoPlist(info, EXPECTED)).toEqual([]);
    expect(v.checkInfoPlist({ ...info, LSMinimumSystemVersion: undefined }, EXPECTED)).toEqual([
      `Info.plist LSMinimumSystemVersion = undefined, beklenen ${JSON.stringify(EXPECTED.minimumSystemVersion)}`,
    ]);
  });
});

describe("güncelleme imzası", () => {
  // Tauri CLI 2.13.1'in kendi attığı imza (anahtar bu iş için üretilip
  // silindi; gizli yarısı hiçbir yere yazılmadı):
  //   tauri signer generate --ci -w anahtar.key
  //   tauri signer sign -f anahtar.key --app-version 0.4.16 N-Terminal.app.tar.gz
  // `tauri build` aynı biçimi üretiyor: BLAKE2b-512 özeti ("ED") ve sürümü
  // taşıyan güvenilir yorum.
  const DATA = Buffer.from("NTerminal guncelleme imzasi fiksturu\n", "utf8");
  const PUB =
    "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDBGMENBNEY2MzQ5RjlDQ0YKUldUUG5KODA5cVFNRCtMWkNTNmVvMEhBNzg4Z25wc2tNb0cxZFlKVVF4Q1lWc3ZTbG1aek8xblQK";
  const SIG =
    "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUUG5KODA5cVFNRDRTV05oZjFmTnp2RHRWOUhuSzhCZ1pwRTZ4ZW13bEpZYVZVY1VaNCtTeGFaTWk5V2J1RmdiWnRzUTF5SHR4NFhRR0F4YWJPeHR1OW94M1liSFRaYnc0PQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3NzA3MzcyCWZpbGU6Ti1UZXJtaW5hbC5hcHAudGFyLmd6CXZlcnNpb246MC40LjE2Cmp0djRkblR2ZTJGYm5Vb2N4aFEwT0IzUzkwbnIrNUhZbnFrb20zYmNIMnNweVF1R00zYTlVelFoZWM1VlJTK1Ztb1RTQzNUQjQzQk1Ud1lNVnNDakNBPT0K";
  const decoded = Buffer.from(SIG, "base64").toString("utf8");

  it("Tauri'nin attığı imza kendi anahtarıyla geçiyor", () => {
    expect(decoded).toContain("\tversion:0.4.16\n");
    expect(v.verifyUpdaterSignature(DATA, SIG, PUB, "0.4.16")).toEqual([]);
  });

  it("tek baytı değişen arşiv düşüyor", () => {
    const tampered = Buffer.from(DATA);
    tampered[0] ^= 1;
    expect(v.verifyUpdaterSignature(tampered, SIG, PUB, "0.4.16")).toEqual(["guncelleme imzasi dosyayla tutmuyor"]);
  });

  it("başka anahtarla atılmış imza uygulamanın anahtarında düşüyor", () => {
    // tauri.conf.json'daki gerçek anahtar: kurulu uygulamalar bu denetimi
    // yapıyor, yani imza başka anahtarla atılırsa HİÇBİRİ güncellenemez.
    // Numaralar minisign'ın anahtar dosyasına yazdığı biçimde.
    const appKeyId = /public key: ([0-9A-F]{16})/.exec(Buffer.from(CONFIG.plugins.updater.pubkey, "base64").toString())?.[1];
    expect(appKeyId).toBeDefined();
    expect(v.verifyUpdaterSignature(DATA, SIG, CONFIG.plugins.updater.pubkey, "0.4.16")).toEqual([
      `imza baska bir anahtarla atilmis (0F0CA4F6349F9CCF; uygulamanin anahtari ${appKeyId})`,
      "guncelleme imzasi dosyayla tutmuyor",
      "imzanin guvenilir yorumu (trusted comment) imzayla tutmuyor",
    ]);
  });

  it("sürümü değiştirilen yorum ve başka sürümün imzası düşüyor", () => {
    const forged = Buffer.from(decoded.replace("version:0.4.16", "version:0.4.17"), "utf8").toString("base64");
    expect(v.verifyUpdaterSignature(DATA, forged, PUB, "0.4.17")).toEqual([
      "imzanin guvenilir yorumu (trusted comment) imzayla tutmuyor",
    ]);
    expect(v.verifyUpdaterSignature(DATA, SIG, PUB, "0.4.17")).toEqual(["imza 0.4.16 surumu icin atilmis, paket 0.4.17"]);
  });

  it("imza olmayan dosya düşüyor", () => {
    expect(v.verifyUpdaterSignature(DATA, "", PUB)).toEqual(["imza dosyasi minisign Ed25519 imzasi degil"]);
    expect(v.verifyUpdaterSignature(DATA, SIG, "")).toEqual(["acik anahtar minisign Ed25519 anahtari degil"]);
  });
});

describe("CI'daki yeri", () => {
  const workflow = readFileSync(join(ROOT, ".github/workflows/build.yml"), "utf8");
  const paket = workflow.slice(workflow.indexOf("\n  paket:"), workflow.indexOf("\n  yayin:"));
  const stepAt = (name: string) => paket.search(new RegExp(`^\\s*- name: ${name}\\s*$`, "m"));

  it("paketlemeden sonra, yüklemeden önce ve yalnızca macOS'ta koşuyor", () => {
    // Yayın işi yalnızca paket işinin sonucuna bakıyor: doğrulama yüklemeden
    // SONRA koşsaydı düştüğünde bile bozuk paket yüklenmiş olurdu.
    const build = stepAt("Paketle");
    const check = stepAt("macOS paketini doğrula");
    const upload = stepAt("Paketleri yükle");
    expect(build, "Paketle adımı yok").toBeGreaterThan(0);
    expect(check, "doğrulama Paketle'den sonra değil").toBeGreaterThan(build);
    expect(upload, "doğrulama yüklemeden önce değil").toBeGreaterThan(check);
    const step = paket.slice(check, upload);
    expect(step).toContain("if: runner.os == 'macOS'");
    expect(step).toContain(`node scripts/macos-verify.mjs ${BUNDLE}\n`);
    expect(step).toContain(`node scripts/macos-verify.mjs --negatif-kontrol ${BUNDLE}\n`);
  });

  it("doğrulanan klasör yüklenen paketlerin klasörü", () => {
    // Ayrışırsa CI ancak 20 dakikalık macOS derlemesinin sonunda "paket yok"
    // diye düşerdi; bu test arayüz işinde, ilk dakikada yakalıyor.
    expect(paket).toContain(`${BUNDLE}/dmg/*.dmg`);
    expect(paket).toContain(`${BUNDLE}/macos/*.app.tar.gz`);
  });

  it.skipIf(process.platform === "darwin")("macOS dışında hiçbir şey denetlemeden düşüyor", () => {
    // Adımın `if` koşulu kalkarsa Windows işi sessizce "doğrulandı" demesin.
    const run = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8" });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("macOS'ta kosar");
  });
});
