#!/usr/bin/env node
// NTerminal - Tauri'nin NSIS (setup.exe) sablonunu kurulu CLI'den cikarip tek
// degisiklikle `src-tauri/nsis/installer.nsi` dosyasina yazar.
//
// Neden uretiliyor, elle yazilmiyor: wix-template.mjs'in basinda. Degisikligin
// gerekcesi uretilen dosyanin basinda (`HEADER`).
//
// Kullanim:
//   node scripts/nsis-template.mjs           sablonu yeniden uret
//   node scripts/nsis-template.mjs --check   kayitli dosya guncel mi (degilse cikis 1)
//
// Ikisi de wix-template.mjs'teki gibi yalnizca Windows'ta is goruyor: kurucu
// orada derleniyor, sablon da CLI'nin o derlemesinden okunuyor.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { generate } from "./wix-template.mjs";

const HEADER = `; NTerminal: Tauri'nin NSIS sablonu, TEK degisiklikle.
;
; ELLE DUZENLENMIYOR. Kurulu Tauri CLI'nin kendi sablonundan uretiliyor:
;     node scripts/nsis-template.mjs
; Tauri guncellenince ayni komut yeniden kosuluyor; tauriConfig.test.ts bu
; dosyanin CLI'deki sablondan kaydigini yakaliyor.
;
; Degisiklik: kurulu surum daha ESKIYSE "once kaldir" sayfasi sorulmuyor, yeni
; surum ayni klasore ustune kuruluyor (NtermUpgrade).
;
; BILDIRILEN (0.4.35): indirilen kurucuyla guncelleyince uygulama gorev
; cubugundaki sabitlemesini kaybetti, yeni dugmesi de bos bir sayfa gosterdi.
;
; KOK NEDEN: o sayfada secili gelen "Uninstall before installing" eski surumun
; kaldiricisini calistiriyor; kaldirici sabitlemeyi ve kisayollari siliyor,
; kurucu yalnizca kisayollari geri koyuyor. Exe de kaldirma ile kurma arasinda
; yok; bos simge o arada onbellege giriyor (bkz. taskbar_icon.rs). Uygulamanin
; icinden guncelleme zaten ustune kuruyor.
;
; Ayni surumu yeniden calistirinca (onar / kaldir), eski surume donerken ve MSI
; kurulumundan gecerken Tauri'nin sayfasi oldugu gibi soruyor.
`;

/** Sayfa bildiriminin yerine: eski surumun ustune kurarken sayfayi atlayan sarmalayici. */
const PAGE = `; NTerminal: kurulu surum daha eskiyse sorulmadan ustune kuruluyor.
Var NtermUpgrade
Page custom NtermPageReinstall PageLeaveReinstall

Function NtermPageReinstall
  StrCpy $NtermUpgrade 0
  Call FindWixInstall
  ReadRegStr $ExistingVersion SHCTX "\${UNINSTKEY}" "DisplayVersion"
  \${If} $WixSearchResult == ""
  \${AndIf} $ExistingVersion != ""
    nsis_tauri_utils::SemverCompare "\${VERSION}" $ExistingVersion
    Pop $VersionCompareResult
    \${If} $VersionCompareResult = 1
      StrCpy $NtermUpgrade 1
      Abort
    \${EndIf}
  \${EndIf}
  Call PageReinstall
FunctionEnd

; Klasor de sorulmuyor: baska bir klasor secilse eski kopya oldugu yerde kalir,
; sabitlenmis dugme onu acmaya devam ederdi.
Function NtermSkipDirectory
  \${IfThen} $NtermUpgrade = 1 \${|} Abort \${|}
  Call SkipIfPassive
FunctionEnd
`;

/** CLI ikilisine gomulu NSIS sablonunu cikarir (satir sonlari LF). */
export function extractTemplate(binary) {
  const data = readFileSync(binary);
  // Sablon ikilide iki sifir bayti arasinda duruyor.
  const anchor = data.indexOf("Target {{installer_target}}");
  const end = anchor < 0 ? -1 : data.indexOf(0, anchor);
  const text = end < 0 ? "" : data.subarray(anchor, end).toString("utf8");
  if (!text.includes("Section Install") || !text.trimEnd().endsWith("FunctionEnd")) {
    throw new Error(`NSIS sablonu ${binary} icinde bulunamadi; Tauri CLI'nin bicimi degismis olabilir`);
  }
  return text.replace(/\r\n/g, "\n");
}

/** Sablona NTerminal'in degisikligini uygular. */
export function patchTemplate(template) {
  const swap = (text, from, to) => {
    // Tam olarak BIR kez: degilse Tauri sablonu degistirmis, yeri kaymis.
    const hits = text.split(from).length - 1;
    if (hits !== 1) throw new Error(`"${from.trim()}" ${hits} kez bulundu (1 bekleniyordu); sablon degismis`);
    return text.replace(from, () => to);
  };
  const page = swap(template, "Page custom PageReinstall PageLeaveReinstall\n", PAGE);
  const directory = "\n!insertmacro MUI_PAGE_DIRECTORY\n";
  return (
    HEADER +
    swap(
      page,
      `!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive${directory}`,
      `!define MUI_PAGE_CUSTOMFUNCTION_PRE NtermSkipDirectory${directory}`,
    )
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generate("src-tauri/nsis/installer.nsi", "nsis-template.mjs", (binary) => patchTemplate(extractTemplate(binary)));
}
