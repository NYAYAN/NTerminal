import { describe, expect, it } from "vitest";

import { reopenCommand, type OpenAgent } from "./agentReopen";
import type { ShellFamily } from "./shellQuote";

/**
 * Güncellemeden sonra session'ı geri açan komut.
 *
 * Komut kullanıcı bakmadan çalışıyor. Yanlışının bedeli: istemi ikinci kez
 * göndermek, izin sormayan session'ı soran hâle çevirmek, yanlış klasörde
 * çalışmak ya da eski konuşmanın yerine boş bir session açmak.
 */

const ID = "11111111-1111-4111-8111-111111111111";
const YOLO = "--dangerously-skip-permissions";

function ac(patch: Partial<OpenAgent>, family: ShellFamily = "posix") {
  const agent = { tool: "claude", sessionId: ID, saved: true, typed: null, args: [], folder: null };
  return reopenCommand({ ...agent, ...patch } as OpenAgent, family);
}
/** Yazılan satırdan; seçenekler Claude'a olduğu gibi gitmiş. */
const yazilan = (typed: string, args: string[] = []) => ac({ typed, args });

describe("claude'un kendisi yazılmış", () => {
  it("aynı seçeneklerle, kimliğiyle", () => {
    expect(yazilan("claude")).toBe(`claude --resume ${ID}`);
    expect(yazilan(`claude ${YOLO}`)).toBe(`claude --resume ${ID} ${YOLO}`);
    expect(yazilan(`claude --mcp-config a.json b.json --add-dir "../ortak kod" --verbose`)).toBe(
      `claude --resume ${ID} --mcp-config a.json b.json --add-dir "../ortak kod" --verbose`,
    );
    expect(yazilan(`claude --settings=./x.json ${YOLO}`)).toBe(
      `claude --resume ${ID} --settings=./x.json ${YOLO}`,
    );
  });

  it("istem hiçbir yazılışıyla yeniden gönderilmiyor", () => {
    const beklenen = `claude --resume ${ID} ${YOLO}`;
    for (const satir of [
      `claude ${YOLO} "giriş hatasını düzelt; sonra test et"`,
      `claude "şunu yap" ${YOLO}`,
      `claude ${YOLO} -- --verbose diye bir seçenek ekle`,
      `claude ${YOLO} düzelt`,
    ]) {
      expect(yazilan(satir), satir).toBe(beklenen);
    }
    // Değer alan seçeneğin ardındaki İKİNCİ sözcük istem.
    expect(yazilan(`claude --effort high "şunu yap"`)).toBe(`claude --resume ${ID} --effort high`);
  });

  it("eski session seçimi ve tanınmayan seçenek düşüyor", () => {
    const baska = "22222222-2222-4222-8222-222222222222";
    for (const satir of [
      "claude --continue",
      "claude -c",
      `claude --resume ${baska}`,
      `claude -r ${baska} --fork-session`,
      `claude --session-id ${baska}`,
      "claude --worktree deneme",
      "claude --yeni-secenek degeri",
    ]) {
      expect(yazilan(`${satir} ${YOLO}`), satir).toBe(`claude --resume ${ID} ${YOLO}`);
    }
  });

  it("session'ın hatırladıkları yalnızca konuşulmamış session'da veriliyor", () => {
    // Açılışta verilen ad ve model sonradan `/rename`, `/model` ile değişmiş olabilir.
    const typed = `claude --name proje --model opus ${YOLO}`;
    expect(ac({ typed })).toBe(`claude --resume ${ID} ${YOLO}`);
    expect(ac({ typed, saved: false })).toBe(`claude --name proje --model opus ${YOLO}`);
  });

  it("izin sormayan kip geri gelmiyor, yeniden veriliyor", () => {
    expect(yazilan("claude --permission-mode bypassPermissions")).toBe(
      `claude --resume ${ID} --permission-mode bypassPermissions`,
    );
    expect(yazilan("claude --permission-mode=bypassPermissions")).toBe(
      `claude --resume ${ID} --permission-mode=bypassPermissions`,
    );
    expect(yazilan("claude --permission-mode plan")).toBe(`claude --resume ${ID}`);
  });

  it("satırın öncesi: ortam ataması ve sarmalayıcı kalıyor, komşu komut yeniden koşmuyor", () => {
    expect(yazilan(`ANTHROPIC_MODEL=opus claude ${YOLO}`)).toBe(
      `ANTHROPIC_MODEL=opus claude --resume ${ID} ${YOLO}`,
    );
    expect(yazilan(`caffeinate -i claude ${YOLO}`)).toBe(
      `caffeinate -i claude --resume ${ID} ${YOLO}`,
    );
    expect(yazilan(`npx -y @anthropic-ai/claude-code@latest ${YOLO}`)).toBe(
      `npx -y @anthropic-ai/claude-code@latest --resume ${ID} ${YOLO}`,
    );
    expect(yazilan(`git pull && npm i; claude ${YOLO} && echo bitti`)).toBe(
      `claude --resume ${ID} ${YOLO}`,
    );
    expect(yazilan(`claude mcp list && claude ${YOLO}`)).toBe(`claude --resume ${ID} ${YOLO}`);
  });

  it("tek seferlik ve alt komut: geri açılacak ekran yok", () => {
    expect(yazilan(`claude -p "özetle"`)).toBeNull();
    expect(ac({ typed: "./dongu.sh", args: ["--print", "özetle"] })).toBeNull();
    expect(ac({ typed: "claude remote-control", args: ["remote-control"], saved: false })).toBeNull();
  });
});

describe("başka bir komut Claude'u açmış", () => {
  it("seçenekleri geçiren başlatıcı yine kullanılıyor", () => {
    // Başlatıcının kendi eklediği `--mcp-config` satıra yazılmıyor: yine ekleyecek.
    expect(
      ac({
        typed: `claude-dev ${YOLO} --name "yeni proje"`,
        args: [YOLO, "--name", "yeni proje", "--mcp-config", "/x/mcp.json"],
      }),
    ).toBe(`claude-dev --resume ${ID} ${YOLO}`);
  });

  it("geçirdiği görülmediyse Claude'un kendisi, gerçek seçeneklerle", () => {
    const args = [YOLO, "--add-dir", "/Users/x/ortak kod"];
    const beklenen = `claude --resume ${ID} ${YOLO} --add-dir '/Users/x/ortak kod'`;
    for (const typed of [
      "claude-dev",
      "/usr/bin/python3 /Users/x/baslat.py",
      `python3 baslat.py ${YOLO}`,
      "c",
      "bash",
      null,
      `claude-dev "kapanmayan tırnak`,
    ]) {
      expect(ac({ typed, args }), String(typed)).toBe(beklenen);
    }
  });

  it("kendisi istem ya da session seçimi ekleyen başlatıcı kullanılmıyor", () => {
    const beklenen = `claude --resume ${ID} ${YOLO}`;
    expect(yazilan(`claude-dev ${YOLO}`, ["NOTLAR.md'yi oku", YOLO])).toBe(beklenen);
    expect(yazilan(`claude-dev ${YOLO}`, ["--continue", YOLO])).toBe(beklenen);
  });

  it("argümanlar okunamadıysa yalın sürdürme", () => {
    expect(yazilan(`claude-dev ${YOLO}`)).toBe(`claude --resume ${ID}`);
  });

  it("kabuğa güvenle yazılamayan değer seçeneğiyle birlikte düşüyor", () => {
    const args = ["--append-system-prompt", "bir\niki", YOLO];
    expect(ac({ args }, "powershell")).toBe(`claude --resume ${ID} ${YOLO}`);
    // `"C:\\a b\\"`: ters bölü kapanan tırnağı yutardı.
    expect(ac({ args: ["--add-dir", "C:\\a b\\", YOLO] }, "cmd")).toBe(`claude --resume ${ID} ${YOLO}`);
    const ayar = ["--settings", '{"env":{}}', YOLO];
    expect(ac({ args: ayar })).toBe(`claude --resume ${ID} --settings '{"env":{}}' ${YOLO}`);
    expect(ac({ args: ayar }, "powershell")).toBe(`claude --resume ${ID} ${YOLO}`);
    expect(ac({ args: ["--settings", "", YOLO] })).toBe(`claude --resume ${ID} ${YOLO}`);
    expect(ac({ args: [YOLO, "--settings"] })).toBe(`claude --resume ${ID} ${YOLO}`);
  });

  it("çok satırlı talimat bash ve zsh'te tek satırda veriliyor", () => {
    // Betiğin eklediği sistem talimatı konuşmayla geri gelmiyor.
    const args = ["--append-system-prompt", "Ali'nin \\d kuralı!\n\tiki", YOLO];
    expect(ac({ args })).toBe(
      `claude --resume ${ID} --append-system-prompt $'Ali\\x27nin \\x5cd kuralı\\x21\\n\\x09iki' ${YOLO}`,
    );
  });

  it("argümandaki kabuk karakteri çalışmıyor", () => {
    const args = ["--add-dir", "$(rm -rf ~)", "`x`", "a'b"];
    expect(ac({ args })).toBe(`claude --resume ${ID} --add-dir '$(rm -rf ~)' '\`x\`' 'a'\\''b'`);
  });
});

describe("klasör", () => {
  it("Claude başka klasörde açılmışsa önce oraya", () => {
    const patch = { typed: `cd proje && claude ${YOLO}`, folder: "/w/yeni proje" };
    expect(ac(patch)).toBe(`cd '/w/yeni proje' && claude --resume ${ID} ${YOLO}`);
    const win = { typed: "cd proje; claude", folder: "D:\\is\\yeni proje" };
    expect(ac(win, "powershell")).toBe(`cd 'D:\\is\\yeni proje'; claude --resume ${ID}`);
    expect(ac({ ...win, typed: "cd proje && claude" }, "cmd")).toBe(
      `cd /d "D:\\is\\yeni proje" && claude --resume ${ID}`,
    );
  });

  it("tek başına yazılmış başlatıcı klasörüne kendisi gidiyor", () => {
    const patch = { args: [YOLO], folder: "/w/alt" };
    expect(ac({ ...patch, typed: `./baslat.sh ${YOLO}` })).toBe(
      `./baslat.sh --resume ${ID} ${YOLO}`,
    );
    expect(ac({ ...patch, typed: `cd alt && ./baslat.sh ${YOLO}` })).toBe(
      `cd /w/alt && ./baslat.sh --resume ${ID} ${YOLO}`,
    );
  });
});

describe("Windows kabukları", () => {
  it("tırnaklı yol PowerShell'de `&` ile çalışıyor", () => {
    expect(ac({ typed: `& "C:\\Program Files\\claude.exe" ${YOLO}` }, "powershell")).toBe(
      `& "C:\\Program Files\\claude.exe" --resume ${ID} ${YOLO}`,
    );
    expect(ac({ typed: `"C:\\Program Files\\claude.exe" ${YOLO}` }, "cmd")).toBe(
      `"C:\\Program Files\\claude.exe" --resume ${ID} ${YOLO}`,
    );
  });

  it("ters bölü Windows'ta yolun parçası, POSIX'te kaçış", () => {
    expect(ac({ typed: "claude --add-dir C:\\a\\ --verbose" }, "powershell")).toBe(
      `claude --resume ${ID} --add-dir C:\\a\\ --verbose`,
    );
    expect(ac({ typed: "claude --plugin-dir /a/b\\ c düzelt" })).toBe(
      `claude --resume ${ID} --plugin-dir /a/b\\ c`,
    );
  });
});

describe("öteki araçlar ve bozuk kimlik", () => {
  it("kendi sürdürme komutuyla, gerekiyorsa klasöründe", () => {
    expect(ac({ tool: "codex", typed: "codex --yolo" })).toBe(`codex resume ${ID}`);
    expect(ac({ tool: "gemini", folder: "/w/app" })).toBe(`cd /w/app && gemini --resume ${ID}`);
    expect(ac({ tool: "codex", typed: "cx" })).toBe(`codex resume ${ID}`);
    expect(ac({ tool: "codex", typed: 'codex exec "test et"' })).toBeNull();
  });

  it("kabuğa yazılamayacak kimlikte komut yok", () => {
    expect(ac({ sessionId: "x; rm -rf ~" })).toBeNull();
    expect(ac({ tool: "codex", sessionId: "$(x)" })).toBeNull();
  });
});
