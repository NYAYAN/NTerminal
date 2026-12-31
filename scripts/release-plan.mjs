#!/usr/bin/env node
// NTerminal - yayin isinin karari: bu kosu yayin yapacak mi?
//
// KARAR RELEASE'E BAKIYOR, ETIKETE DEGIL. OLCULEN HATA (0.4.34, 31 Aralik
// 2026): `gh release create` etiketi olusturdu, GitHub ardindan HTTP 500 verdi
// ve Release cikmadi. Is yalnizca etikete baktigi icin sonraki kosular "zaten
// yayinlandi" deyip yesil bitti; 0.4.34 hic yayinlanmadi.
//
//   Release yayinda                      -> yapilacak bir sey yok
//   daha yeni bir surum yayinda          -> yayin yok (asagida)
//   etiket yok                           -> bu commit'te yayinla
//   etiket bu commit'te, Release yok     -> yayinla: yarim kalan is yeniden kosuyor
//   etiket baska commit'te, Release yok  -> akisi ETIKETTE baslat: buradaki
//                                           paketler o commit'in degil
//
// Daha yeni surum: eski bir yayini sonradan tamamlamak onu GitHub'in "son
// yayin"i yapardi. Kurulu uygulamalar `releases/latest`i okuyor, yeni surumu
// gormez olurlardi.
//
// GitHub'a ulasamamak "Release yok" DEGIL: istek birkac kez deneniyor, olmazsa
// is dusuyor ve hicbir sey yayinlanmiyor.
//
// Yalnizca Actions'ta kosuyor (build.yml > yayin). Cikti (`GITHUB_OUTPUT`):
//   etiket    v<surum>  (package.json)
//   yayinla   evet | hayir
//   onceki    notlarin basladigi etiket, yani son yayin; ilk yayinda bos

import { appendFileSync, readFileSync } from "node:fs";

const env = process.env;
const REPO = `${env.GITHUB_API_URL || "https://api.github.com"}/repos/${env.GITHUB_REPOSITORY}`;
const WORKFLOW = "build.yml";
/** Gecici hatada denemeler arasi bekleme (ms); testler kisaltiyor. */
const WAITS = (env.RELEASE_PLAN_WAITS || "2000,5000,15000").split(",").map(Number);

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const tag = `v${version}`;

const say = (level, message) => console.log(`::${level}::${message}`);

/** GitHub API'si: `404` -> null, gecici hata yeniden deneniyor, geri kalani hata. */
async function github(path, post) {
  let problem;
  for (const wait of [...WAITS, null]) {
    try {
      const res = await fetch(REPO + path, {
        method: post ? "POST" : "GET",
        body: post && JSON.stringify(post),
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${env.GH_TOKEN}`,
          "x-github-api-version": "2022-11-28",
        },
        signal: AbortSignal.timeout(20_000),
      });
      // Baslatma isteginin yaniti bos (204).
      if (res.ok) return post ? true : await res.json();
      if (res.status === 404) return null;
      problem = `HTTP ${res.status}`;
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      problem = err.cause?.code ?? err.message;
    }
    if (wait !== null) await new Promise((done) => setTimeout(done, wait));
  }
  throw new Error(`GitHub yanıt vermedi (${path}: ${problem})`);
}

/** Etiketin gosterdigi commit; etiket yoksa null. */
async function tagCommit() {
  let object = (await github(`/git/ref/tags/${tag}`))?.object ?? null;
  // Aciklamali etiket once kendi nesnesini gosteriyor, commit onun icinde.
  while (object?.type === "tag") object = (await github(`/git/tags/${object.sha}`)).object;
  return object?.sha ?? null;
}

/** `a`, `b`den yeni mi. Sayi sayi: 0.4.10, 0.4.9'dan yeni. */
function isNewer(a, b) {
  const parts = (v) => v.replace(/^v/i, "").split(/[.+-]/).slice(0, 3).map(Number);
  const [x, y] = [parts(a), parts(b)];
  const at = x.findIndex((n, i) => n !== y[i]);
  return at >= 0 && x[at] > y[at];
}

/** Yarim kalmis yayini kendi commit'inde tamamlatir. */
async function resume(commit) {
  const runs = await github(`/actions/workflows/${WORKFLOW}/runs?branch=${tag}&per_page=20`);
  const running = (runs?.workflow_runs ?? []).some((run) => run.status !== "completed");
  if (!running && !(await github(`/actions/workflows/${WORKFLOW}/dispatches`, { ref: tag }))) {
    throw new Error(`${WORKFLOW} ${tag} etiketinde başlatılamadı`);
  }
  say(
    "warning",
    `${tag} etiketi ${commit.slice(0, 7)} commit'inde duruyor ama yayını yok: yarım kalmış. ` +
      `Akış o etikette ${running ? "zaten koşuyor" : "başlatıldı"}; yayın onun sonunda çıkacak.`,
  );
}

async function plan() {
  const onTag = env.GITHUB_REF.startsWith("refs/tags/");
  if (onTag && env.GITHUB_REF_NAME !== tag) {
    throw new Error(`Etiket ${env.GITHUB_REF_NAME} ama uygulamanın sürümü ${version}`);
  }
  if (await github(`/releases/tags/${tag}`)) {
    say("notice", `${tag} zaten yayında, sürüm yükseltilmediği için yayın yok.`);
    return { publish: false };
  }
  const latest = (await github("/releases/latest"))?.tag_name ?? "";
  if (latest && isNewer(latest, tag)) {
    say("warning", `Daha yeni bir sürüm yayında (${latest}), ${tag} yayınlanmadı.`);
    return { publish: false };
  }
  // Etikette kosarken paketler zaten o commit'in.
  const commit = onTag ? null : await tagCommit();
  if (commit && commit !== env.GITHUB_SHA) {
    await resume(commit);
    return { publish: false };
  }
  say("notice", commit ? `${tag} yarım kalmış, bu koşu tamamlıyor.` : `${tag} bu commit'te yayınlanacak.`);
  return { publish: true, latest };
}

try {
  const { publish, latest = "" } = await plan();
  appendFileSync(
    env.GITHUB_OUTPUT,
    `etiket=${tag}\nyayinla=${publish ? "evet" : "hayir"}\nonceki=${latest}\n`,
  );
} catch (err) {
  say("error", `${err.message}. Yayın yapılmadı; "Re-run failed jobs" yeniden dener.`);
  process.exitCode = 1;
}
