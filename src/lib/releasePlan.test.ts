import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * Yayın işinin kararı (`scripts/release-plan.mjs`) ve Release'i çıkaran adım.
 *
 * ÖLÇÜLEN HATA (0.4.34): `gh release create` etiketi oluşturdu, GitHub ardından
 * HTTP 500 verdi, Release çıkmadı. İş yalnızca etikete baktığı için sonraki
 * koşular "zaten yayınlandı" deyip yeşil bitti. Böyle bir hata ancak gerçek
 * bir yayında görülür; burada betiğin kendisi sahte bir GitHub'a karşı koşuyor.
 */

const ROOT = process.cwd();
const WORKFLOW = readFileSync(join(ROOT, ".github/workflows/build.yml"), "utf8").replace(/\r\n/g, "\n");
const YAYIN = WORKFLOW.slice(WORKFLOW.indexOf("\n  yayin:"));

/** Her test ayrı bir süreç başlatıyor; yüklü bir makinede açılışı saniyeleri buluyor. */
const PROCESS = { timeout: 20_000 };

const SHA = "a".repeat(40);
const OTHER = "b".repeat(40);

/** Sahte GitHub'daki durum. Sürüm 1.2.10; son yayın aksi söylenmedikçe 1.2.9. */
interface Hub {
  published: string[];
  latest: string | null;
  /** Etiketin gösterdiği commit; `annotated` ise araya etiket nesnesi giriyor. */
  tag: string | null;
  annotated: boolean;
  /** Etikette şu an koşan bir akış var mı. */
  running: boolean;
  /** Yolun bir parçası → o yola verilecek hata kodları, sırayla. */
  errors: Record<string, number[]>;
}

let dir: string;
let server: Server;
let hub: Hub;
let calls: { method: string; path: string; body: string }[];

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "nterm-yayin-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "1.2.10" }));
  hub = { published: ["v1.2.9"], latest: "v1.2.9", tag: null, annotated: false, running: false, errors: {} };
  calls = [];
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (part: Buffer) => (body += part.toString()));
    req.on("end", () => {
      const path = (req.url ?? "").replace("/repos/sahip/depo", "");
      calls.push({ method: req.method ?? "", path, body });
      const failing = Object.entries(hub.errors).find(([part, codes]) => path.includes(part) && codes.length > 0);
      const [status, answer] = failing ? [failing[1].shift(), {}] : reply(path, req.method ?? "");
      res.writeHead(status ?? 500, { "content-type": "application/json" });
      res.end(status === 204 ? undefined : JSON.stringify(answer));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});

afterEach(async () => {
  await new Promise((done) => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

function reply(path: string, method: string): [number, unknown] {
  const missing: [number, unknown] = [404, { message: "Not Found" }];
  const release = /^\/releases\/tags\/(.+)$/.exec(path)?.[1];
  if (release) return hub.published.includes(release) ? [200, { tag_name: release }] : missing;
  if (path === "/releases/latest") return hub.latest ? [200, { tag_name: hub.latest }] : missing;
  if (path === "/git/ref/tags/v1.2.10") {
    if (!hub.tag) return missing;
    return [200, { object: hub.annotated ? { type: "tag", sha: "nesne" } : { type: "commit", sha: hub.tag } }];
  }
  if (path === "/git/tags/nesne") return [200, { object: { type: "commit", sha: hub.tag } }];
  if (path.startsWith("/actions/workflows/build.yml/runs?branch=v1.2.10")) {
    return [200, { workflow_runs: [{ status: "completed" }, ...(hub.running ? [{ status: "in_progress" }] : [])] }];
  }
  if (path === "/actions/workflows/build.yml/dispatches" && method === "POST") return [204, null];
  return [500, { message: `beklenmeyen istek: ${path}` }];
}

const dispatches = () => calls.filter((c) => c.path.endsWith("/dispatches"));

function run(command: string, args: string[], env: Record<string, string>, cwd = dir) {
  return new Promise<{ code: number | null; out: string }>((done, fail) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env } });
    let out = "";
    child.stdout.on("data", (part: Buffer) => (out += part.toString()));
    child.stderr.on("data", (part: Buffer) => (out += part.toString()));
    child.on("error", fail);
    child.on("close", (code) => done({ code, out }));
  });
}

/** Betiği main'de (ya da verilen etikette) koşar; `GITHUB_OUTPUT`u nesne olarak verir. */
async function plan(ref = "refs/heads/main") {
  const output = join(dir, "cikti");
  writeFileSync(output, "");
  const { code, out } = await run(process.execPath, [join(ROOT, "scripts/release-plan.mjs")], {
    GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    GITHUB_REPOSITORY: "sahip/depo",
    GITHUB_REF: ref,
    GITHUB_REF_NAME: ref.replace(/^refs\/(heads|tags)\//, ""),
    GITHUB_SHA: SHA,
    GITHUB_OUTPUT: output,
    GH_TOKEN: "sahte",
    RELEASE_PLAN_WAITS: "5,5",
  });
  const pairs = readFileSync(output, "utf8").trim().split("\n").filter(Boolean).map((l) => l.split("="));
  return { code, out, output: Object.fromEntries(pairs) as Record<string, string> };
}

describe("yayın kararı", PROCESS, () => {
  it("yeni sürüm: etiket ve yayın yok, bu commit'te yayınlanıyor", async () => {
    const { code, output } = await plan();
    expect(code).toBe(0);
    // Notlar son YAYINDAN başlıyor, son etiketten değil.
    expect(output).toEqual({ etiket: "v1.2.10", yayinla: "evet", onceki: "v1.2.9" });
  });

  it("deponun ilk yayını: notların başlangıcı yok", async () => {
    hub.published = [];
    hub.latest = null;
    expect((await plan()).output).toEqual({ etiket: "v1.2.10", yayinla: "evet", onceki: "" });
  });

  it("sürüm zaten yayında: yayın yok", async () => {
    hub.published.push("v1.2.10");
    hub.latest = "v1.2.10";
    hub.tag = OTHER;
    const { code, out, output } = await plan();
    expect(code).toBe(0);
    expect(output.yayinla).toBe("hayir");
    expect(out).toContain("::notice::v1.2.10 zaten yayında");
    expect(dispatches(), "çıkmış yayın yeniden başlatıldı").toEqual([]);
  });

  it("yarım kalan yayın aynı commit'te yeniden koşulunca tamamlanıyor", async () => {
    hub.tag = SHA;
    const { code, output } = await plan();
    expect(code).toBe(0);
    expect(output).toMatchObject({ yayinla: "evet", onceki: "v1.2.9" });
  });

  it("açıklamalı etiket de commit'ine kadar izleniyor", async () => {
    hub.tag = SHA;
    hub.annotated = true;
    expect((await plan()).output.yayinla).toBe("evet");
  });

  it("yarım kalan yayın başka commit'teyse akış o etikette başlatılıyor", async () => {
    hub.tag = OTHER;
    const { code, out, output } = await plan();
    expect(code).toBe(0);
    // Buradaki paketler etiketteki commit'in değil: yayınlansaydı "1.2.10"
    // etiketi bir kodu, kurucusu başka bir kodu gösterirdi.
    expect(output.yayinla).toBe("hayir");
    expect(dispatches().map((c) => JSON.parse(c.body) as unknown)).toEqual([{ ref: "v1.2.10" }]);
    expect(out, "yarım yayın sessiz geçildi").toContain("::warning::v1.2.10 etiketi bbbbbbb commit'inde");
  });

  it("o etikette koşan bir akış varsa ikincisi başlatılmıyor", async () => {
    hub.tag = OTHER;
    hub.running = true;
    const { output, out } = await plan();
    expect(output.yayinla).toBe("hayir");
    expect(dispatches()).toEqual([]);
    expect(out).toContain("zaten koşuyor");
  });

  it("akış başlatılamazsa iş düşüyor", async () => {
    hub.tag = OTHER;
    hub.errors = { "/dispatches": [403] };
    const { code, out, output } = await plan();
    expect(code).toBe(1);
    expect(output).toEqual({});
    expect(out).toContain("::error::");
  });

  it("daha yeni bir sürüm yayındaysa eskisi 'son yayın' yapılmıyor", async () => {
    // 1.2.11 > 1.2.10; metin karşılaştırması 1.2.9'u da yeni sanırdı.
    hub.latest = "v1.2.11";
    hub.tag = OTHER;
    const { code, out, output } = await plan();
    expect(code).toBe(0);
    expect(output.yayinla).toBe("hayir");
    expect(dispatches()).toEqual([]);
    expect(out).toContain("::warning::Daha yeni bir sürüm yayında (v1.2.11)");
  });

  it("GitHub'ın geçici hatası atlatılıyor", async () => {
    hub.errors = { "/releases/tags/": [500, 502], "/git/ref/": [429] };
    expect((await plan()).output.yayinla).toBe("evet");
  });

  it("GitHub yanıt vermiyorsa 'yayın yok' sayılmıyor: iş düşüyor", async () => {
    hub.errors = { "/releases/tags/": [500, 500, 500] };
    const { code, out, output } = await plan();
    expect(code).toBe(1);
    expect(output, "yanıtsız GitHub'da yayın kararı verildi").toEqual({});
    expect(out).toContain("HTTP 500");
  });

  it("izin hatası boşuna yeniden denenmiyor", async () => {
    hub.errors = { "/releases/tags/": [403, 403] };
    expect((await plan()).code).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it("etikette koşan akış yayınlıyor, etiketin commit'ine bakmadan", async () => {
    // Elle itilen ya da yarım kalan yayının etiketi: paketler zaten onun.
    hub.tag = OTHER;
    expect((await plan("refs/tags/v1.2.10")).output.yayinla).toBe("evet");
    expect(dispatches(), "etiketteki koşu kendini yeniden başlattı").toEqual([]);
  });

  it("etiketteki koşu, yayın bu arada çıktıysa ikinci kez yayınlamıyor", async () => {
    hub.published.push("v1.2.10");
    const { code, output } = await plan("refs/tags/v1.2.10");
    expect(code).toBe(0);
    expect(output.yayinla).toBe("hayir");
  });

  it("sürümle eşleşmeyen etiket yayınlanmıyor", async () => {
    const { code, out } = await plan("refs/tags/v1.3.0");
    expect(code).toBe(1);
    expect(out).toContain("Etiket v1.3.0 ama uygulamanın sürümü 1.2.10");
    expect(calls).toEqual([]);
  });
});

describe("yayın işi kararı kullanıyor", () => {
  it("karar adımı betiği jetonla koşuyor, akış başlatma izni var", () => {
    expect(YAYIN).toMatch(/id: surum\n\s+env:\n\s+GH_TOKEN: \$\{\{ github\.token \}\}\n\s+run: node scripts\/release-plan\.mjs/);
    expect(YAYIN).toMatch(/permissions:\n\s+contents: write\n\s+actions: write\n/);
  });

  it("karardan sonraki her adım ona bağlı", () => {
    const after = YAYIN.slice(YAYIN.indexOf("release-plan.mjs\n\n")).split(/\n {6}- name: /).slice(1);
    expect(after.length).toBeGreaterThanOrEqual(3);
    for (const step of after) {
      expect(step, step.split("\n")[0]).toContain("if: steps.surum.outputs.yayinla == 'evet'");
    }
  });

  it("main'deki ve etiketteki koşu yarıda kesilmiyor", () => {
    expect(WORKFLOW).toContain(
      "cancel-in-progress: ${{ github.ref != 'refs/heads/main' && !startsWith(github.ref, 'refs/tags/') }}",
    );
    // Yarım yayını tamamlayan koşu elle başlatmayla geliyor.
    expect(WORKFLOW).toMatch(/\n {2}workflow_dispatch:/);
  });
});

/**
 * Release'i çıkaran adım, iş akışındaki betiğiyle. Sahte `gh` ilk
 * `failures` denemede hata veriyor; `view` yayındaki dosya sayısını söylüyor.
 *
 * `gh` ve `sleep` ayrı betikler değil, aynı kabuğun işlevleri: Windows'ta her
 * alt süreç yarım saniyeyi bulabiliyor ve üç denemeli testler beş saniyelik
 * sınırı aşıyordu.
 */
const BASH = process.platform === "win32" ? "C:\\Program Files\\Git\\bin\\bash.exe" : "/bin/bash";

describe.skipIf(!existsSync(BASH))("Release'i çıkaran adım", PROCESS, () => {
  const step = YAYIN.slice(YAYIN.indexOf("- name: Etiket ve Release oluştur"));
  const script = step
    .slice(step.indexOf("run: |\n") + "run: |\n".length)
    .split("\n")
    .map((line) => line.slice(10))
    .join("\n");

  async function publish(failures: number, options: { onceki?: string; uploaded?: number } = {}) {
    mkdirSync(join(dir, "paketler"));
    for (const name of ["a.exe", "b c.msi", "latest.json"]) writeFileSync(join(dir, "paketler", name), "");
    const stubs = `cagri=0
gh() {
  if [[ "$2" == view ]]; then echo ${options.uploaded ?? 0}; return 0; fi
  cagri=$((cagri + 1)); printf '%s|' "$@" >> cagri; echo >> cagri
  (( cagri > ${failures} ))
}
sleep() { echo "$1" >> bekleme; }
`;
    writeFileSync(join(dir, "adim.sh"), stubs + script);
    // Actions `run:` adımını `bash -e` ile koşuyor.
    const result = await run(BASH, ["-e", "adim.sh"], {
      ETIKET: "v1.2.10",
      ONCEKI: options.onceki ?? "v1.2.9",
      GITHUB_SHA: SHA,
      GITHUB_REPOSITORY: "sahip/depo",
    });
    const read = (name: string) =>
      existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8").trim().split("\n") : [];
    return { ...result, creates: read("cagri").map((l) => l.split("|").slice(0, -1)), waits: read("bekleme") };
  }

  it("ilk denemede çıkıyor: etiket, commit, son yayından başlayan notlar, bütün dosyalar", async () => {
    const { code, creates, waits } = await publish(0);
    expect(code).toBe(0);
    expect(waits).toEqual([]);
    expect(creates).toHaveLength(1);
    const [args] = creates;
    expect(args.slice(0, 5)).toEqual(["release", "create", "v1.2.10", "--target", SHA]);
    expect(args[args.indexOf("--notes-start-tag") + 1]).toBe("v1.2.9");
    expect(args[args.indexOf("--notes") + 1]).toContain("https://github.com/sahip/depo#paketi-indirip-kurmak");
    expect(args.slice(-3)).toEqual(["paketler/a.exe", "paketler/b c.msi", "paketler/latest.json"]);
  });

  it("ilk yayında notların başlangıcı verilmiyor", async () => {
    const { creates } = await publish(0, { onceki: "" });
    expect(creates[0]).not.toContain("--notes-start-tag");
    expect(creates[0], "boş bir bağımsız değişken kaldı").not.toContain("");
  });

  it("GitHub'ın geçici hatasında yeniden deniyor", async () => {
    const { code, creates, waits } = await publish(2);
    expect(code).toBe(0);
    expect(creates).toHaveLength(3);
    expect(waits).toEqual(["15", "30"]);
  });

  it("hata gelse de yayın bütün dosyalarıyla çıktıysa yeniden denemiyor", async () => {
    const { code, out, creates } = await publish(9, { uploaded: 3 });
    expect(code).toBe(0);
    expect(creates).toHaveLength(1);
    expect(out).toContain("bütün paketleriyle yayında");
  });

  it("üç deneme de düşerse iş düşüyor; eksik dosyalı yayın tamam sayılmıyor", async () => {
    const { code, out, creates } = await publish(9, { uploaded: 2 });
    expect(code).toBe(1);
    expect(creates).toHaveLength(3);
    expect(out).toContain("::error::v1.2.10 üç denemede yayınlanamadı");
  });
});
