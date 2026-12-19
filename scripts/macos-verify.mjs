#!/usr/bin/env node
// NTerminal - macOS paketini Apple'in kendi araclariyla (codesign, hdiutil,
// lipo, otool) dogrular. CI'in macOS isinde "Paketle"den sonra, paketler
// yuklenmeden ONCE kosuyor: bir sey tutmazsa is dusuyor ve yayin cikmiyor.
//
// NEDEN: macOS paketinin bozuklugu derlemede gorunmuyor, paketi indiren
// kullanicinin ekraninda gorunuyor.
// - OLCULEN (macOS 27): yalnizca baglayici imzali paket "hasarli, Cop'e
//   tasiyin" diyor ve "Yine de Ac" HIC cikmiyor; ad-hoc muhurlu pakette
//   cikiyor (bkz. docs/gelistirme.md > "macOS paketinin imzasi ve ilk
//   acilis"). Ikisini ayiran tek sey is akisindaki
//   `APPLE_SIGNING_IDENTITY: "-"`; satir kaybolsa derleme yine yesil biterdi.
// - Guncelleme arsivinin koku kayarsa ya da `.sig` baska bir anahtarla
//   atilirsa kurulu uygulamalarin HICBIRI o surume gecemiyor; bu da ancak
//   yayindan sonra, kullanicilarin makinesinde anlasiliyor.
// - v0.4.16'dan beri ikili UniformTypeIdentifiers'a bagli (rfd 0.18, macOS
//   11+). Dilimlerin en dusuk macOS'u Info.plist'tekini asarsa uygulama
//   aradaki surumlerde kuruluyor ama acilista dusuyor.
//
// Denetimler:
//   1. .app: `codesign --verify --deep --strict`; her dilimde kimlik, ad-hoc
//      imza, muhurlu kaynaklar ve imzaya bagli Info.plist; `linker-signed` yok.
//   2. Info.plist: kimlik, surum ve en dusuk macOS tauri.conf.json'dakiyle ayni.
//   3. Ikili: x86_64 + arm64 (tek mimarili paket Intel Mac'te hic acilmiyor);
//      dilimlerin en dusuk macOS'u Info.plist'tekini asmiyor; yalnizca sistem
//      kutuphanelerine bagli; calistirma izni var.
//   4. Guncelleme arsivi (yalnizca imza anahtari varken uretiliyor):
//      tauri-plugin-updater her yolun ILK bilesenini atip kalanini kurulu
//      .app'in YERINE koyuyor, yani tek kok, "./" ve "._" yok. Acilan .app
//      paketle bayt bayt ayni ve imzasi gecerli; `.sig` uygulamanin acik
//      anahtariyla ve bu surum icin atilmis (uygulamanin kurmadan once
//      yaptigi denetim).
//   5. DMG: `hdiutil verify`; baglaninca icindeki .app paketle ayni ve imzasi
//      gecerli; "Applications" kisayolu /Applications'a gidiyor.
//
// `--negatif-kontrol`: paketin bir kopyasinda muhurlu bir dosyayi (simge)
// bozup 1-3'u o kopyaya uyguluyor; denetim bunu YAKALAMAZSA cikis kodu 1.
// Boylece her CI kosusu denetimin gercek araclarla gercekten dusebildigini de
// gosteriyor: hep "tamam" diyen bir denetim hicbir seyi denetlemiyor.
//
// `spctl --assess` bilerek yok: ad-hoc paketi her zaman reddediyor, yani
// iyi paketi bozuktan ayirmiyor. Imza bilerek AD-HOC bekleniyor; Developer
// ID'ye gecilirse `checkCodesignDetails`in beklentisi de degismeli.
//
// Saf denetimler disa aktariliyor: src/lib/macosVerify.test.ts onlari macOS
// araclari olmadan, ornek ciktilarla sinar.
//
// Kullanim (macOS). CI'daki gibi evrensel ve ad-hoc imzali paket bekliyor:
//   NTERMINAL_SIGNING_IDENTITY=- npm run bundle -- --target universal-apple-darwin
//   node scripts/macos-verify.mjs [--negatif-kontrol] [bundle-klasoru]
// Klasor verilmezse src-tauri/target/universal-apple-darwin/release/bundle.

import { spawnSync } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_BUNDLE = "src-tauri/target/universal-apple-darwin/release/bundle";

/** Evrensel paketin dilimleri. */
export const ARCHES = ["x86_64", "arm64"];

/** Yalnizca bunlarin altindaki kutuphaneler her Mac'te var; paket hicbirini tasimiyor. */
const SYSTEM_LIBRARY_DIRS = ["/usr/lib/", "/System/Library/"];

/** Ed25519 acik anahtarinin DER (SPKI) oneki; ardindan 32 baytlik anahtar geliyor. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** Surumleri sayi sayi karsilastirir: "11.0" ile "11.0.0" esit. */
export function compareVersions(a, b) {
  const x = String(a).split(".").map(Number);
  const y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

/**
 * Guncelleme arsivinin `tar -tzf` listesi. tauri-plugin-updater her yolun ilk
 * bilesenini atip kalanini kurulu .app'in yerine koyuyor: liste
 * "./N-Terminal.app/..." olsaydi "." atilir, yeni .app kurulu uygulamanin
 * ICINE acilirdi.
 */
export function checkTarListing(lines, appName) {
  const problems = [];
  const entries = lines.map((line) => line.trim()).filter(Boolean);
  if (entries.length === 0) problems.push("guncelleme arsivi bos");
  for (const entry of entries) {
    const parts = entry.split("/").filter(Boolean);
    if (entry.startsWith("/") || parts.includes(".") || parts.includes("..")) {
      problems.push(`arsivde uygunsuz yol: ${entry}`);
    } else if (parts[0] !== appName) {
      problems.push(`arsivde ${appName} disinda kok kayit: ${entry}`);
    }
    // macOS'un tar'i genisletilmis ozellikleri "._x" kaydi olarak ekliyor
    // (COPYFILE_DISABLE yoksa); acilinca paketin icine dusup muhru bozuyor.
    if (parts.some((part) => part.startsWith("._"))) {
      problems.push(`arsivde AppleDouble kaydi: ${entry}`);
    }
  }
  return problems;
}

/**
 * `codesign -dvvv -a <dilim>` ciktisi (stderr). Beklenen: ad-hoc imza, takim
 * yok, kimlik paketin kimligi, kaynaklar muhurlu, Info.plist imzaya bagli.
 * "Signature=adhoc" TEK BASINA yetmiyor: eski "hasarli" paket de onu
 * yaziyordu. Farki kimlik (ikilinin ozetinden turemis
 * `nterminal-9bd84406411f3fc4`), `linker-signed` bayragi, `Sealed
 * Resources=none` ve `Info.plist=not bound`.
 */
export function checkCodesignDetails(text, { identifier, arch }) {
  const problems = [];
  const field = (name) => text.match(new RegExp(`^${name}=(.*)$`, "m"))?.[1].trim();
  const id = field("Identifier");
  if (id !== identifier) problems.push(`${arch}: imza kimligi ${id ?? "yok"}, beklenen ${identifier}`);
  const signature = field("Signature");
  if (signature !== "adhoc") problems.push(`${arch}: imza ad-hoc degil (Signature=${signature ?? "yok"})`);
  const team = field("TeamIdentifier");
  if (team !== "not set") {
    problems.push(`${arch}: ad-hoc imzada takim kimligi beklenmiyordu (TeamIdentifier=${team ?? "yok"})`);
  }
  const flags = text.match(/^CodeDirectory .*flags=0x[0-9a-f]+\(([^)]*)\)/m)?.[1].split(",");
  if (!flags) {
    problems.push(`${arch}: CodeDirectory bayraklari okunamadi`);
  } else if (flags.includes("linker-signed")) {
    problems.push(`${arch}: yalnizca baglayici imzasi (linker-signed): kaynaklar muhursuz, macOS paketi "hasarli" der`);
  }
  if (!/^Sealed Resources version=2\b/m.test(text)) {
    problems.push(`${arch}: kaynaklar muhurlu degil (Sealed Resources=${field("Sealed Resources") ?? "satir yok"})`);
  }
  if (!/^Info\.plist entries=\d+/m.test(text)) {
    problems.push(`${arch}: Info.plist imzaya bagli degil (Info.plist=${field("Info\\.plist") ?? "satir yok"})`);
  }
  return problems;
}

/** `lipo -archs` ciktisi: iki dilim de olmali (tek mimarili paket Intel Mac'te acilmiyor). */
export function checkArchs(text) {
  const got = text.trim().split(/\s+/).filter(Boolean).sort();
  const want = [...ARCHES].sort();
  return got.join(" ") === want.join(" ")
    ? []
    : [`ikilinin dilimleri "${got.join(" ")}", beklenen "${want.join(" ")}"`];
}

/** `otool -l` ciktisindaki en dusuk macOS surumleri (LC_BUILD_VERSION; eski ikililerde LC_VERSION_MIN_MACOSX). */
export function parseMinimumVersions(text) {
  const versions = [];
  for (const block of text.split(/^Load command \d+\s*$/m).slice(1)) {
    const cmd = block.match(/^\s*cmd (\S+)/m)?.[1];
    const key = cmd === "LC_BUILD_VERSION" ? "minos" : cmd === "LC_VERSION_MIN_MACOSX" ? "version" : null;
    const value = key ? block.match(new RegExp(`^\\s*${key} (\\S+)`, "m"))?.[1] : undefined;
    if (value) versions.push(value);
  }
  return versions;
}

/** `otool -L` ciktisindaki bagli kutuphaneler; ilk satir dosyanin kendisi. */
export function parseLinkedLibraries(text) {
  return text
    .split("\n")
    .filter((line) => /^\s+\S/.test(line))
    .map((line) => line.trim().replace(/\s+\(compatibility version.*$/, ""));
}

/** Bir dilimin `otool -l` ve `otool -L` ciktilari. */
export function checkSlice(arch, loadCommands, linkedLibraries, minimumSystemVersion) {
  const problems = [];
  const versions = parseMinimumVersions(loadCommands);
  if (versions.length === 0) problems.push(`${arch}: en dusuk macOS surumu okunamadi (LC_BUILD_VERSION yok)`);
  for (const version of versions) {
    if (!/^\d+(\.\d+)*$/.test(version)) {
      problems.push(`${arch}: en dusuk macOS surumu okunamadi: ${version}`);
    } else if (compareVersions(version, minimumSystemVersion) > 0) {
      problems.push(
        `${arch}: dilimin en dusuk macOS'u ${version}, Info.plist ${minimumSystemVersion} diyor: ` +
          `aradaki surumlerde uygulama kuruluyor ama acilista dusuyor`,
      );
    }
  }
  const libraries = parseLinkedLibraries(linkedLibraries);
  if (libraries.length === 0) problems.push(`${arch}: bagli kutuphane listesi okunamadi`);
  const foreign = libraries.filter((lib) => !SYSTEM_LIBRARY_DIRS.some((dir) => lib.startsWith(dir)));
  if (foreign.length > 0) problems.push(`${arch}: pakette olmayan kutuphaneye bagli: ${foreign.join(", ")}`);
  return problems;
}

/** Info.plist (`plutil -convert json`) tauri.conf.json'daki degerlerle. */
export function checkInfoPlist(info, { identifier, version, minimumSystemVersion }) {
  const want = {
    CFBundleIdentifier: identifier,
    CFBundleShortVersionString: version,
    LSMinimumSystemVersion: minimumSystemVersion,
  };
  return Object.entries(want)
    .filter(([key, value]) => info[key] !== value)
    .map(([key, value]) => `Info.plist ${key} = ${JSON.stringify(info[key])}, beklenen ${JSON.stringify(value)}`);
}

/** minisign anahtar numarasi, minisign'in yazdigi bicimde (ters bayt sirasi, buyuk harf). */
const keyIdText = (bytes) => Buffer.from(bytes).reverse().toString("hex").toUpperCase();

/**
 * Tauri guncelleme imzasi (minisign, Ed25519). `sigText`: `.sig` dosyasinin
 * icerigi (minisign imza dosyasinin base64'u); `pubKeyB64`: tauri.conf.json >
 * plugins.updater.pubkey. tauri-plugin-updater kurmadan once AYNI denetimi
 * yapiyor: imza baska bir anahtarla atilmissa kurulu uygulamalarin hicbiri bu
 * surume gecemez.
 */
export function verifyUpdaterSignature(data, sigText, pubKeyB64, version) {
  const pubLines = Buffer.from(pubKeyB64, "base64").toString("utf8").trim().split(/\r?\n/);
  const pubRaw = Buffer.from(pubLines.at(-1) ?? "", "base64");
  if (pubRaw.length !== 42 || pubRaw.subarray(0, 2).toString("latin1") !== "Ed") {
    return ["acik anahtar minisign Ed25519 anahtari degil"];
  }
  const keyId = pubRaw.subarray(2, 10);
  const publicKey = createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, pubRaw.subarray(10)]),
    format: "der",
    type: "spki",
  });

  // Imza dosyasi: untrusted comment / imza / trusted comment / genel imza.
  const sigLines = Buffer.from(sigText.trim(), "base64").toString("utf8").trim().split(/\r?\n/);
  const sigRaw = Buffer.from(sigLines[1] ?? "", "base64");
  const algorithm = sigRaw.subarray(0, 2).toString("latin1");
  const trustedPrefix = "trusted comment: ";
  if (
    sigLines.length < 4 ||
    !sigLines[2].startsWith(trustedPrefix) ||
    sigRaw.length !== 74 ||
    (algorithm !== "ED" && algorithm !== "Ed")
  ) {
    return ["imza dosyasi minisign Ed25519 imzasi degil"];
  }
  const problems = [];
  const sigKeyId = sigRaw.subarray(2, 10);
  if (!sigKeyId.equals(keyId)) {
    problems.push(`imza baska bir anahtarla atilmis (${keyIdText(sigKeyId)}; uygulamanin anahtari ${keyIdText(keyId)})`);
  }
  const signature = sigRaw.subarray(10);
  // "ED": dosyanin BLAKE2b-512 ozeti imzali (Tauri boyle atiyor); "Ed": dosyanin kendisi.
  const message = algorithm === "ED" ? createHash("blake2b512").update(data).digest() : data;
  if (!verify(null, message, publicKey, signature)) problems.push("guncelleme imzasi dosyayla tutmuyor");
  const trusted = sigLines[2].slice(trustedPrefix.length);
  const globalSignature = Buffer.from(sigLines[3], "base64");
  if (
    globalSignature.length !== 64 ||
    !verify(null, Buffer.concat([signature, Buffer.from(trusted, "utf8")]), publicKey, globalSignature)
  ) {
    problems.push("imzanin guvenilir yorumu (trusted comment) imzayla tutmuyor");
  }
  // Tauri CLI 2.13'ten beri `tauri build` surumu yoruma yaziyor
  // (`version:0.4.16`) ve genel imza onu da kapsiyor. Baska bir surum, eski
  // ya da yanlis bir paketin imzasi demek.
  const signedVersion = trusted
    .split("\t")
    .find((part) => part.startsWith("version:"))
    ?.slice("version:".length);
  if (version && signedVersion !== undefined && signedVersion !== version) {
    problems.push(`imza ${signedVersion} surumu icin atilmis, paket ${version}`);
  }
  return problems;
}

// --- macOS'ta kosan kisim -----------------------------------------------------

/** Araci calistirir. codesign ayrintilari stderr'e yaziyor; ikisi de donuyor. */
function tool(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (result.error) throw new Error(`${command} calistirilamadi: ${result.error.message}`);
  const out = result.stdout ?? "";
  const err = result.stderr ?? "";
  return { ok: result.status === 0, out, err, all: `${out}${err}`.trim() };
}

/** Uzun arac ciktisinin ilk satirlari, tek satirda. */
function brief(text, count = 4) {
  const lines = text.trim().split("\n");
  const head = lines.slice(0, count).join(" | ");
  return lines.length > count ? `${head} | ... (+${lines.length - count} satir)` : head;
}

/** Ham ciktiyi GitHub gunlugunde katlanmis bir grup olarak yazar (yerelde duz metin). */
function group(title, text) {
  console.log(`::group::${title}`);
  console.log(text.trim());
  console.log("::endgroup::");
}

/** `codesign -dvvv` ciktisindan gunluge yazilan ozet. */
function signatureSummary(text) {
  const pick = (re) => text.match(re)?.[1] ?? "?";
  return [
    `kimlik ${pick(/^Identifier=(.*)$/m)}`,
    `Signature=${pick(/^Signature=(.*)$/m)}`,
    `bayraklar ${pick(/flags=0x[0-9a-f]+(\([^)]*\))/m)}`,
    pick(/^(Sealed Resources.*)$/m),
    `CDHash=${pick(/^CDHash=(.*)$/m)}`,
  ].join(", ");
}

/** Bulunan sorunlari toplar ve her satiri gunluge yazar. */
function createReport() {
  const problems = [];
  const fail = (line) => {
    problems.push(line);
    console.log(`  HATA: ${line}`);
  };
  const note = (line) => console.log(`  ${line}`);
  /** Bir denetimin sonucu: sorun yoksa `ok()`un dondurdugu satir yaziliyor. */
  const add = (found, ok) => {
    found.forEach(fail);
    if (found.length === 0) note(ok());
  };
  return { problems, fail, note, add };
}

/** `codesign --verify --deep --strict`: muhurlu her dosya ve ic imzalar yerinde mi. */
function verifySeal(path, label, report) {
  const result = tool("codesign", ["--verify", "--deep", "--strict", "--verbose=2", path]);
  report.add(
    result.ok ? [] : [`${label}: codesign dogrulamasi dustu: ${brief(result.all)}`],
    () => `${label}: codesign --verify --deep --strict gecerli`,
  );
}

/** Paketin calistirilabiliri (Info.plist > CFBundleExecutable). */
function executableOf(app, info) {
  return join(app, "Contents/MacOS", String(info.CFBundleExecutable ?? ""));
}

/** Calistirilabilir yerinde ve herkes icin calistirma izni tasiyor mu (Tauri 755 yaziyor). */
function checkExecutable(path, label, report) {
  if (!existsSync(path) || !statSync(path).isFile()) {
    report.fail(`${label}: calistirilabilir yok: ${path}`);
    return false;
  }
  const mode = statSync(path).mode & 0o777;
  if ((mode & 0o111) !== 0o111) report.fail(`${label}: ikilinin calistirma izni eksik (${mode.toString(8)})`);
  return true;
}

/** Iki .app bayt bayt ayni mi (`diff -r`). */
function compareTrees(original, copy, label, report) {
  const result = tool("diff", ["-r", original, copy]);
  report.add(
    result.ok ? [] : [`${label}: icindeki .app paketten farkli: ${brief(result.all)}`],
    () => `${label}: icindeki .app paketle bayt bayt ayni`,
  );
}

/** 1-3: .app'in kendisi. Info.plist'i donduruyor (calistirilabilirin adi icin). */
function verifyApp(app, expected, report, label = "paket") {
  verifySeal(app, label, report);
  for (const arch of ARCHES) {
    const details = tool("codesign", ["-dvvv", "-a", arch, app]);
    group(`codesign -dvvv -a ${arch}`, details.all);
    report.add(
      details.ok
        ? checkCodesignDetails(details.err, { identifier: expected.identifier, arch })
        : [`${arch}: codesign -dvvv dustu: ${brief(details.all)}`],
      () => `${arch} imzasi: ${signatureSummary(details.err)}`,
    );
  }

  const plist = tool("plutil", ["-convert", "json", "-o", "-", join(app, "Contents/Info.plist")]);
  const info = plist.ok ? JSON.parse(plist.out) : {};
  report.add(
    plist.ok ? checkInfoPlist(info, expected) : [`Info.plist okunamadi: ${brief(plist.all)}`],
    () =>
      `Info.plist: ${info.CFBundleIdentifier} ${info.CFBundleShortVersionString}, ` +
      `en dusuk macOS ${info.LSMinimumSystemVersion}`,
  );

  const exe = executableOf(app, info);
  if (!checkExecutable(exe, label, report)) return info;
  const archs = tool("lipo", ["-archs", exe]);
  report.add(archs.ok ? checkArchs(archs.out) : [`lipo dustu: ${brief(archs.all)}`], () => `ikili dilimleri: ${archs.out.trim()}`);
  for (const arch of ARCHES) {
    const loadCommands = tool("otool", ["-arch", arch, "-l", exe]).out;
    const libraries = tool("otool", ["-arch", arch, "-L", exe]).out;
    report.add(
      checkSlice(arch, loadCommands, libraries, expected.minimumSystemVersion),
      () =>
        `${arch}: en dusuk macOS ${parseMinimumVersions(loadCommands).join(", ")}, ` +
        `${parseLinkedLibraries(libraries).length} sistem kutuphanesi`,
    );
  }
  return info;
}

/** 4: guncelleme arsivi ve imzasi. */
function verifyArchive(bundle, app, info, config, report) {
  const appName = basename(app);
  const archive = join(bundle, "macos", `${appName}.tar.gz`);
  const sig = `${archive}.sig`;
  console.log(`== ${archive}`);
  if (!existsSync(archive) && !existsSync(sig)) {
    report.note("yok: imza anahtari (TAURI_SIGNING_PRIVATE_KEY) tanimli degil, arsiv denetimi atlandi");
    return;
  }
  if (!existsSync(archive) || !existsSync(sig)) {
    report.fail(`guncelleme arsivi ile imzasindan yalnizca biri var: ${basename(existsSync(archive) ? archive : sig)}`);
    return;
  }

  const listing = tool("tar", ["-tzf", archive]);
  const entries = listing.out.split("\n").filter(Boolean);
  report.add(
    listing.ok ? checkTarListing(entries, appName) : [`arsiv listelenemedi: ${brief(listing.all)}`],
    () => `${entries.length} kayit, hepsi ${appName}/ altinda`,
  );

  const dir = mkdtempSync(join(tmpdir(), "nterminal-arsiv-"));
  try {
    const extracted = tool("tar", ["-xzf", archive, "-C", dir]);
    const copy = join(dir, appName);
    if (!extracted.ok) {
      report.fail(`arsiv acilamadi: ${brief(extracted.all)}`);
    } else if (!existsSync(copy)) {
      report.fail(`acilan arsivde ${appName} yok`);
    } else {
      compareTrees(app, copy, "guncelleme arsivi", report);
      checkExecutable(executableOf(copy, info), "guncelleme arsivi", report);
      verifySeal(copy, "guncelleme arsivi", report);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  report.add(
    verifyUpdaterSignature(readFileSync(archive), readFileSync(sig, "utf8"), config.plugins.updater.pubkey, config.version),
    () => "imza uygulamanin acik anahtariyla gecerli",
  );
}

/** 5: DMG. */
function verifyDmg(bundle, app, report) {
  const appName = basename(app);
  const dmgDir = join(bundle, "dmg");
  const dmgs = existsSync(dmgDir) ? readdirSync(dmgDir).filter((name) => name.endsWith(".dmg")) : [];
  if (dmgs.length !== 1) {
    report.fail(`${dmgDir}: ${dmgs.length} DMG var, beklenen 1${dmgs.length > 0 ? ` (${dmgs.join(", ")})` : ""}`);
    return;
  }
  const dmg = join(dmgDir, dmgs[0]);
  console.log(`== ${dmg}`);
  const checked = tool("hdiutil", ["verify", dmg]);
  report.add(checked.ok ? [] : [`hdiutil verify dustu: ${brief(checked.all)}`], () => "hdiutil verify: saglama toplamlari gecerli");

  const mount = mkdtempSync(join(tmpdir(), "nterminal-dmg-"));
  const attach = () => tool("hdiutil", ["attach", "-readonly", "-nobrowse", "-noautoopen", "-mountpoint", mount, dmg]);
  let attached = attach();
  if (!attached.ok) {
    // Paketleme DMG'yi az once ayirdi; "kaynak mesgul" bir kez daha denemeye deger.
    spawnSync("sleep", ["5"]);
    attached = attach();
  }
  if (!attached.ok) {
    report.fail(`DMG baglanamadi: ${brief(attached.all)}`);
  } else {
    try {
      const inner = join(mount, appName);
      if (existsSync(inner)) {
        compareTrees(app, inner, "DMG", report);
        verifySeal(inner, "DMG", report);
      } else {
        report.fail(`DMG'de ${appName} yok`);
      }
      let link = null;
      try {
        link = readlinkSync(join(mount, "Applications"));
      } catch {
        // yok ya da kisayol degil; asagida raporlaniyor
      }
      report.add(
        link === "/Applications"
          ? []
          : [`DMG'de Applications kisayolu ${link === null ? "yok" : `"${link}" gosteriyor`}, beklenen /Applications`],
        () => "DMG: Applications kisayolu /Applications'a gidiyor",
      );
    } finally {
      const detached = tool("hdiutil", ["detach", mount]).ok || tool("hdiutil", ["detach", "-force", mount]).ok;
      if (!detached) console.log(`  uyari: DMG ayrilamadi (${mount})`);
    }
  }
  try {
    // Bos baglama noktasi. Birim hala bagliysa rmdir ona dokunmuyor (EBUSY).
    rmdirSync(mount);
  } catch {
    // ayrilamadi ya da klasoru hdiutil kaldirdi
  }
}

/**
 * `--negatif-kontrol`: paketin kopyasinda muhurlu bir dosyanin sonuna bir
 * bayt ekleniyor ve ayni denetim (1-3) muhrun bozuldugunu yakalamali.
 * Yakaladiysa true.
 */
function negativeControl(app, expected) {
  const dir = mkdtempSync(join(tmpdir(), "nterminal-bozuk-"));
  try {
    const copy = join(dir, basename(app));
    // ditto izinleri, genisletilmis ozellikleri ve imzayi oldugu gibi kopyaliyor.
    const copied = tool("ditto", [app, copy]);
    if (!copied.ok) throw new Error(`paket kopyalanamadi: ${brief(copied.all)}`);
    const resources = join(copy, "Contents/Resources");
    const victim = readdirSync(resources).find((name) => statSync(join(resources, name)).isFile());
    if (!victim) throw new Error("Contents/Resources'ta muhurlu dosya yok");
    appendFileSync(join(resources, victim), Buffer.from([0]));

    console.log(`== negatif kontrol: kopyada Contents/Resources/${victim} sonuna 1 bayt eklendi`);
    console.log("   (asagidaki HATA satirlari BEKLENEN: bozuk kopyanin denetimi)");
    const report = createReport();
    verifyApp(copy, expected, report, "bozuk kopya");
    return report.problems.some((problem) => problem.startsWith("bozuk kopya: codesign dogrulamasi dustu"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main(args) {
  if (process.platform !== "darwin") {
    console.error("bu betik macOS'ta kosar (codesign, hdiutil, lipo, otool)");
    process.exit(2);
  }
  const negative = args[0] === "--negatif-kontrol";
  const bundle = resolve((negative ? args[1] : args[0]) ?? DEFAULT_BUNDLE);
  const config = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"));
  const expected = {
    identifier: config.identifier,
    version: config.version,
    minimumSystemVersion: config.bundle?.macOS?.minimumSystemVersion,
  };
  if (!expected.minimumSystemVersion) {
    console.error("::error::tauri.conf.json'da bundle.macOS.minimumSystemVersion yok");
    process.exit(1);
  }
  const app = join(bundle, "macos", `${config.productName}.app`);
  if (!existsSync(app)) {
    console.error(`::error::paket yok: ${app}`);
    process.exit(1);
  }

  if (negative) {
    if (negativeControl(app, expected)) {
      console.log("\nnegatif kontrol: muhru bozulan kopya yakalandi (beklenen)");
    } else {
      console.error("::error::negatif kontrol: muhru bozulan kopya denetimden gecti; denetim bozuk paketi yakalamiyor");
      process.exitCode = 1;
    }
    return;
  }

  const report = createReport();
  console.log(`== ${app}`);
  const info = verifyApp(app, expected, report);
  verifyArchive(bundle, app, info, config, report);
  verifyDmg(bundle, app, report);

  console.log("");
  if (report.problems.length > 0) {
    for (const problem of report.problems) console.error(`::error::${problem}`);
    console.error(`macOS paketi dogrulanamadi: ${report.problems.length} sorun`);
    process.exitCode = 1;
    return;
  }
  console.log("macOS paketi dogrulandi");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
