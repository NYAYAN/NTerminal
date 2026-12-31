import { describe, expect, it } from "vitest";

import { commandAgent, copyCommands, isSafeAgentId, resumeCommand } from "./agents";

/**
 * Hangi araç çalışıyor?
 *
 * İSTEK: "bir sekmede claude açarsam o zaman bunlar gözükmeli, gemini
 * kullanırsam gemini, codex ise codex, bunları belirlemen önemli." Yanlış
 * tanınan bir komut listeyi başka aracın oturumlarına geçiriyor.
 */

const ID = "0199a213-81c0-7800-8aa1-bbab2a035a53";
const tool = (command: string) => commandAgent(command)?.tool ?? null;

describe("komuttan araç", () => {
  it("her aracın kendi adı", () => {
    for (const name of ["claude", "codex", "gemini", "grok", "qwen"]) {
      expect(tool(name)).toBe(name);
      expect(tool(`${name} "testleri düzelt"`)).toBe(name);
    }
  });

  it("yolla, Windows uzantısıyla, ortam atamasıyla ve zincirin içinde", () => {
    expect(tool("/opt/homebrew/bin/gemini")).toBe("gemini");
    expect(tool("C:\\Users\\a\\AppData\\Roaming\\npm\\codex.cmd")).toBe("codex");
    expect(tool("GEMINI_MODEL=x gemini")).toBe("gemini");
    expect(tool("cd ~/proje && codex")).toBe("codex");
  });

  it("paketi indirip çalıştıran", () => {
    expect(tool("npx @anthropic-ai/claude-code")).toBe("claude");
    expect(tool("npx -y @openai/codex@latest")).toBe("codex");
    expect(tool("bunx @google/gemini-cli")).toBe("gemini");
    expect(tool("npx @qwen-code/qwen-code@0.1.2 --continue")).toBe("qwen");
    expect(tool("npx cowsay codex")).toBe(null);
  });

  it("adı geçen ama aracı açmayan komut", () => {
    for (const command of [
      "vim claude",
      "cat codex.md",
      "claude-notes",
      "geminify",
      "npm install -g @openai/codex",
      "",
    ]) {
      expect(tool(command), command).toBe(null);
    }
    expect(commandAgent(null)).toBe(null);
  });

  it("ekranı olmayan çalıştırma ve bakım komutları araca geçirmiyor", () => {
    for (const command of [
      "claude mcp list",
      "claude update",
      // İşi arka plana verip dönen ve onları yöneten komutlar.
      'claude --bg "özetle"',
      "claude agents --json",
      "claude stop 1a2b3c4d",
      'claude -p "özetle"',
      'codex exec "testleri koş"',
      "codex login",
      'gemini -p "özetle"',
      "gemini mcp add x",
      "grok sessions list",
      "qwen auth",
    ]) {
      expect(tool(command), command).toBe(null);
    }
  });

  it("tırnaklı istem alt komut sanılmıyor", () => {
    expect(tool('claude "mcp nedir"')).toBe("claude");
    expect(tool("codex 'login sayfasını düzelt'")).toBe("codex");
    // Codex'te `-p` profil seçiyor, tek seferlik çalıştırma değil.
    expect(tool("codex -p is")).toBe("codex");
  });
});

describe("komuttan oturum", () => {
  it("açıkça yazılmış kimlik", () => {
    for (const command of [
      `claude --resume ${ID}`,
      `claude -r "${ID}"`,
      `claude --resume=${ID}`,
      `claude --session-id ${ID}`,
      `codex resume ${ID}`,
      `gemini --resume ${ID}`,
      `grok -r ${ID}`,
      `qwen --resume ${ID}`,
    ]) {
      expect(commandAgent(command), command).toMatchObject({ sessionId: ID, resumes: false });
    }
  });

  it("kimliği yazılmamış sürdürme", () => {
    for (const command of [
      "claude -c",
      "claude --resume",
      'claude --resume "giriş hatası"',
      "codex resume --last",
      "gemini --resume latest",
      "grok --continue",
    ]) {
      expect(commandAgent(command), command).toMatchObject({ sessionId: null, resumes: true });
    }
  });

  it("yeni oturum ve çatal: sürdürülen kimlik bu sekmenin değil", () => {
    expect(commandAgent("codex")).toEqual({ tool: "codex", sessionId: null, resumes: false });
    for (const command of [`claude --resume ${ID} --fork-session`, `codex fork ${ID}`]) {
      expect(commandAgent(command), command).toMatchObject({ sessionId: null, resumes: false });
    }
  });
});

describe("sürdürme komutu", () => {
  it("her araçta kendi biçimi; komut yeniden okununca aynı oturum", () => {
    expect(resumeCommand({ tool: "claude", id: ID })).toBe(`claude --resume ${ID}`);
    expect(resumeCommand({ tool: "codex", id: ID })).toBe(`codex resume ${ID}`);
    for (const name of ["claude", "codex", "gemini", "grok", "qwen"] as const) {
      expect(commandAgent(resumeCommand({ tool: name, id: ID }))).toEqual({
        tool: name,
        sessionId: ID,
        resumes: false,
      });
    }
  });

  it("kopyalanan: çalışan aracın içine `/resume <kimlik>`, yanında kabuk komutu", () => {
    // İSTEK: "kopyalamaya basınca /resume <kimlik> bu şekilde kopyalasın."
    for (const name of ["claude", "codex", "qwen"] as const) {
      const session = { tool: name, id: ID };
      expect(copyCommands(session)).toEqual([`/resume ${ID}`, resumeCommand(session)]);
    }
    // Bu ikisinin `/resume`u kimliği yok sayıp seçim ekranını açıyor.
    for (const name of ["gemini", "grok"] as const) {
      expect(copyCommands({ tool: name, id: ID })).toEqual([`${name} --resume ${ID}`]);
    }
  });

  it("kabuğa zararlı bir şey yazılmıyor", () => {
    // Kimlik araçların dosyalarından geliyor; komut bir KABUKTA koşuyor.
    for (const id of ["a;rm -rf ~", "$(id)", "a b", "`id`", "-p", "../x", "", "a\nb", "a|b"]) {
      expect(isSafeAgentId(id), JSON.stringify(id)).toBe(false);
      expect(resumeCommand({ tool: "claude", id })).toBe(null);
      expect(copyCommands({ tool: "claude", id })).toEqual([]);
    }
    expect(isSafeAgentId("a".repeat(129))).toBe(false);
  });
});
