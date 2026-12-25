import { describe, expect, it } from "vitest";

import {
  commandProgram,
  isClaudeCommand,
  opensShell,
  resolveProfile,
  runsClaude,
  shellBadge,
} from "./labels";
import { healTabProfiles } from "./tabs";
import type { Group, Profile, TabState } from "../types";

/**
 * Sekme rozetinde görünen `?`.
 *
 * BİLDİRİLEN HATA: kenar çubuğundaki sekmeler kabuk adı yerine `?` gösteriyor.
 *
 * Sebebi bir çizim hatası değil, iki tarafın aynı soruya farklı cevap
 * vermesiydi. Sekme kabuğunu bir profil KİMLİĞİ ile tutuyor. Kimlik boşa
 * düşünce:
 *
 *   * Rust tarafı (`store::resolve_profile`) varsayılan profile düşüyor ve
 *     sekme sorunsuz açılıyor;
 *   * arayüz ise TAM eşleşme arıyor, bulamıyor ve `shellBadge(undefined)`
 *     çağırıyordu — yani `?`.
 *
 * Kimliğin boşa düşmesi ender bir durum da değil: bir profili silmek ona bağlı
 * bütün sekmeleri, "Ayarları varsayılanlara döndür" ise AÇIK OLAN HER SEKMEYİ
 * aynı anda kopuk bırakıyor (sıfırlama profilleri yeniden tarayıp hepsine yeni
 * kimlik veriyor).
 *
 * Buradaki testler iki tarafı da bağlıyor: `resolveProfile` düşüş sırasını
 * Rust'takiyle aynı yapıyor, `healTabProfiles` de bağı kalıcı olarak onarıyor.
 */

function profile(id: string, kind: Profile["kind"], name = id): Profile {
  return {
    id,
    name,
    kind,
    shell: "",
    args: [],
    cwd: null,
    env: {},
    shellIntegration: true,
    color: null,
    icon: null,
    unavailable: false,
  };
}

function tab(id: string, profileId: string): TabState {
  return {
    id,
    title: "",
    customTitle: null,
    profileId,
    cwd: null,
    createdAt: 0,
    lastActiveAt: 0,
    hasScrollback: false,
    lastCommand: null,
    locked: false,
  };
}

function group(id: string, tabs: TabState[], defaultProfileId: string | null = null): Group {
  return {
    id,
    name: id,
    color: null,
    icon: null,
    collapsed: false,
    favorite: false,
    ungrouped: false,
    defaultProfileId,
    defaultCwd: null,
    env: {},
    activeTabId: tabs[0]?.id ?? null,
    tabs,
  };
}

const PWSH = profile("prof-1", "pwsh", "PowerShell 7");
const CMD = profile("prof-2", "cmd", "Komut İstemi");

describe("profil çözümü", () => {
  it("kimlik eşleşiyorsa o profil", () => {
    expect(resolveProfile([PWSH, CMD], "prof-2", "prof-1")).toBe(CMD);
  });

  it("kimlik boşa düşmüşse varsayılana iner", () => {
    // Silinmiş profile bağlı sekme. Kabuk varsayılanla açılıyor; rozet de
    // onu göstermeli.
    expect(resolveProfile([PWSH, CMD], "silinmis", "prof-2")).toBe(CMD);
  });

  it("varsayılan da boşa düşmüşse listenin ilki", () => {
    // Rust tarafındaki üçüncü basamak. Ayar dosyası bozuksa bile sekme bir
    // kabukla açılıyor.
    expect(resolveProfile([PWSH, CMD], "yok", "o-da-yok")).toBe(PWSH);
  });

  it("profil listesi boşsa tanımsız", () => {
    // Gerçekten bilinmeyen tek durum: makinede hiç kabuk bulunamamış.
    expect(resolveProfile([], "prof-1", "prof-1")).toBeUndefined();
  });
});

describe("kabuk rozeti", () => {
  it("türün kısa kodunu veriyor", () => {
    expect(shellBadge(PWSH)).toBe("PS7");
    expect(shellBadge(CMD)).toBe("CMD");
  });

  it("boşa düşmüş kimlik artık ? üretmiyor", () => {
    // Hatanın kendisi. Çözüm zinciri: kimlik bulunamıyor → varsayılana
    // düşülüyor → rozet varsayılanın kodunu gösteriyor.
    expect(shellBadge(resolveProfile([PWSH, CMD], "silinmis", "prof-1"))).toBe("PS7");
  });

  it("? yalnızca hiç profil yokken çıkıyor", () => {
    expect(shellBadge(resolveProfile([], "prof-1"))).toBe("?");
  });
});

describe("Claude Code komutu", () => {
  it("claude ve bayraklı / argümanlı hâlleri", () => {
    for (const command of [
      "claude",
      "claude --continue",
      "claude -r",
      'claude "testleri düzelt"',
      "  claude  ",
    ]) {
      expect(isClaudeCommand(command), command).toBe(true);
    }
  });

  it("yolla ve Windows uzantısıyla çağrılan", () => {
    expect(isClaudeCommand("~/.local/bin/claude")).toBe(true);
    expect(isClaudeCommand("./node_modules/.bin/claude -c")).toBe(true);
    expect(isClaudeCommand("C:\\Users\\a\\AppData\\Roaming\\npm\\claude.cmd")).toBe(true);
    expect(isClaudeCommand("claude.exe")).toBe(true);
  });

  it("ortam ataması ve sarmalayıcı önekleri atlanıyor", () => {
    expect(isClaudeCommand("ANTHROPIC_MODEL=x claude")).toBe(true);
    expect(isClaudeCommand("A=1 B=2 claude")).toBe(true);
    expect(isClaudeCommand("caffeinate -i claude")).toBe(true);
    expect(isClaudeCommand("env FOO=1 claude")).toBe(true);
  });

  it("zincirin herhangi bir halkası", () => {
    expect(isClaudeCommand("cd ~/proje && claude")).toBe(true);
    expect(isClaudeCommand("git pull; claude -c")).toBe(true);
  });

  it("paket çalıştırıcıyla", () => {
    expect(isClaudeCommand("npx @anthropic-ai/claude-code")).toBe(true);
    expect(isClaudeCommand("npx -y @anthropic-ai/claude-code@latest --continue")).toBe(true);
    expect(isClaudeCommand("bunx @anthropic-ai/claude-code")).toBe(true);
    expect(isClaudeCommand("npx create-react-app claude")).toBe(false);
  });

  it("claude'u yalnızca ANAN komutlar Claude değil", () => {
    for (const command of [
      "which claude",
      "echo claude",
      "npm i -g @anthropic-ai/claude-code",
      "cat ~/.claude/settings.json",
      "claude-desktop",
      "vim CLAUDE.md",
      "env",
      "",
    ]) {
      expect(isClaudeCommand(command), command).toBe(false);
    }
    expect(isClaudeCommand(null)).toBe(false);
    expect(isClaudeCommand(undefined)).toBe(false);
  });
});

describe("sekmede Claude çalışıyor mu", () => {
  const at = (lastCommand: string | null) => ({ lastCommand });

  it("yazılan komut yalnızca sürerken sayılıyor", () => {
    expect(runsClaude(at("claude"), true, undefined)).toBe(true);
    expect(runsClaude(at("claude"), false, undefined)).toBe(false);
    expect(runsClaude(at("npm test"), true, undefined)).toBe(false);
  });

  it("süreçten bulunan araç komutun metninden bağımsız", () => {
    expect(runsClaude(at("cc"), true, { tool: "claude" })).toBe(true);
    // cmd komutlarını bildirmiyor: `running` hiç açılmıyor.
    expect(runsClaude(at(null), false, { tool: "claude" })).toBe(true);
    expect(runsClaude(at("cx"), true, { tool: "codex" })).toBe(false);
  });
});

describe("iç içe kabuk", () => {
  it("kabuk açan komutlar", () => {
    for (const command of ["bash", "cmd", "zsh -l", "cd proje && fish", "C:\\Windows\\System32\\cmd.exe"]) {
      expect(opensShell(command), command).toBe(true);
    }
  });

  it("kabukla betik ya da tek komut çalıştıranlar değil", () => {
    for (const command of ["bash kur.sh", "bash -c 'npm test'", "npm start", "", null]) {
      expect(opensShell(command), String(command)).toBe(false);
    }
  });
});

describe("profil bağının onarımı", () => {
  const groups = [
    group("g1", [tab("t1", "prof-1"), tab("t2", "silinmis")], "silinmis"),
    group("g2", [tab("t3", "prof-2")]),
  ];

  it("boşa düşen sekme varsayılana bağlanıyor", () => {
    const healed = healTabProfiles(groups, [PWSH, CMD], "prof-2");
    expect(healed[0].tabs[1].profileId).toBe("prof-2");
  });

  it("sağlam bağlara dokunulmuyor", () => {
    const healed = healTabProfiles(groups, [PWSH, CMD], "prof-2");
    expect(healed[0].tabs[0].profileId).toBe("prof-1");
    expect(healed[1].tabs[0].profileId).toBe("prof-2");
    // Değişmeyen grup nesne kimliğini de koruyor: gereksiz yeniden çizim yok.
    expect(healed[1]).toBe(groups[1]);
  });

  it("grubun varsayılan profili de onarılıyor", () => {
    // Onarılmazsa gruptaki BİR SONRAKİ sekme yine kopuk kimlikle açılırdı.
    const healed = healTabProfiles(groups, [PWSH, CMD], "prof-2");
    expect(healed[0].defaultProfileId).toBe("prof-2");
  });

  it("null varsayılan korunuyor", () => {
    // `null` bir kopuk bağ değil: "uygulamanın varsayılanını kullan" demek.
    const healed = healTabProfiles(groups, [PWSH, CMD], "prof-2");
    expect(healed[1].defaultProfileId).toBe(null);
  });

  it("varsayılan kimlik de geçersizse listenin ilki kullanılıyor", () => {
    const healed = healTabProfiles(groups, [PWSH, CMD], "bu-da-yok");
    expect(healed[0].tabs[1].profileId).toBe("prof-1");
  });

  it("değişiklik yoksa aynı dizi dönüyor", () => {
    const saglam = [group("g", [tab("t", "prof-1")])];
    expect(healTabProfiles(saglam, [PWSH, CMD], "prof-1")).toBe(saglam);
  });

  it("profil listesi boşken hiçbir şey yapılmıyor", () => {
    // Bağlanacak bir şey yok; kimliği silmek bilgiyi tümden atmak olurdu ve
    // profiller geri geldiğinde sekme yanlış kabuğa bağlı kalırdı.
    expect(healTabProfiles(groups, [], "")).toBe(groups);
  });
});

/*
 * Komutun çalıştırdığı program: tam ekran çubuğu (`KeyBar`) ön plandaki
 * programın adını okuyamadığında (Windows) adı buradan alıyor.
 */
describe("komutun programı", () => {
  it("zincirin son halkası: ekranı yöneten program sonda çalışıyor", () => {
    expect(commandProgram("cd notlar && vim yapilacak.md")).toBe("vim");
    expect(commandProgram("git log | less")).toBe("less");
    expect(commandProgram("git pull")).toBe("git");
  });

  it("ortam atamaları, sarmalayıcılar, yol ve uzantı düşüyor", () => {
    expect(commandProgram("EDITOR=nano crontab -e")).toBe("crontab");
    expect(commandProgram("nohup htop")).toBe("htop");
    expect(commandProgram("/usr/local/bin/nvim x")).toBe("nvim");
    expect(commandProgram("C:\\Tools\\vim.exe a.txt")).toBe("vim");
  });

  it("boş halka ya da boş komut program vermiyor", () => {
    expect(commandProgram("sleep 5 &")).toBe("sleep");
    expect(commandProgram("   ")).toBe(null);
    expect(commandProgram(null)).toBe(null);
  });
});
