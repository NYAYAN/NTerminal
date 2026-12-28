import { describe, expect, it } from "vitest";

import type { Group, OpenPort, TabState } from "../types";
import {
  buildNeedsStop,
  buildPorts,
  commandName,
  commandRole,
  hotReloadOf,
  isHotReload,
  projectFolders,
  withGroups,
  type FoundProject,
} from "./projects";

it("komutun listede yazan kısa adı", () => {
  const names = {
    "npm run dev": "dev",
    "npm run start:dev -- --port 4201": "start:dev",
    "pnpm --filter web run build": "build",
    "cd web && yarn test": "test",
    "dotnet publish -c Release": "publish",
    "python manage.py runserver": "runserver",
    "docker compose up": "up",
    vite: "vite",
    "mvn clean package": "package",
    ".\\gradlew.bat bootRun": "bootRun",
  };
  for (const [command, name] of Object.entries(names)) expect(commandName(command), command).toBe(name);
});

it("çalışan programın çıktısını yazan derleme onu durdurmayı gerektiriyor", () => {
  for (const [serving, build, stop] of [
    ["dotnet run", "dotnet build", true],
    ["dotnet watch run", "dotnet build", true],
    ["cd api && dotnet run", "dotnet build", true],
    ["cargo run", "cargo build", true],
    ["dotnet run", "dotnet publish -c Release", false],
    ["dotnet run -c Release", "dotnet publish --configuration Release", true],
    ["cargo run", "cargo build --release", false],
    ["npm run dev", "npm run build", false],
    ["docker compose up", "docker compose build", false],
  ] as const) {
    expect(buildNeedsStop(serving, build), `${serving} / ${build}`).toBe(stop);
  }
});

it("Hot Reload: dotnet run'ın karşılığı, seçenekleriyle", () => {
  expect(hotReloadOf("dotnet run")).toBe("dotnet watch");
  expect(hotReloadOf("dotnet run --launch-profile https")).toBe(
    "dotnet watch run --launch-profile https",
  );
  for (const command of ["dotnet watch", "npm run dev", "cd api && dotnet run", null]) {
    expect(hotReloadOf(command), String(command)).toBe(null);
  }
  expect(["dotnet watch", "dotnet watch run", "dotnet run", null].map(isHotReload)).toEqual([
    ...[true, true, false, false],
  ]);
});

describe("komutun işi", () => {
  const roles = (commands: string[]) => commands.map(commandRole);

  it("başlatanlar", () => {
    for (const command of [
      "npm start",
      "npm run start:dev -- --port 4201",
      "npm --prefix web run dev",
      "yarn dev",
      "pnpm run serve",
      "ng serve --configuration test",
      "npx ng serve",
      "vite",
      "vite --port 5273",
      "dotnet run",
      "dotnet watch run",
      "cargo run --release",
      "npm run tauri dev",
      "cargo tauri dev",
      "docker compose -f test.yml up -d",
      "docker-compose up",
      "python manage.py runserver 0.0.0.0:8000",
      "python -m uvicorn app:app",
      "NODE_ENV=test npm start",
      ".\\gradlew.bat bootRun",
      "C:\\nvm\\npm.cmd start",
      "cd web; npm run dev",
      "java -Xmx1g -jar target/api.jar",
      "mvn spring-boot:run",
      ".\\mvnw.cmd -pl api -am clean spring-boot:run",
      "mvn quarkus:dev",
      "quarkus dev",
      "./gradlew :api:bootRun --args=x",
      "gradle clean run",
      "gradlew quarkusDev",
      "go run ./cmd/api",
      "air",
      "python -m flask --app app run",
      "flask run --port 5001",
      "poetry run uvicorn app:app",
      "uv run fastapi dev main.py",
      "gunicorn app:app",
      "python -m http.server 8000",
      "streamlit run app.py",
      "php artisan serve",
      "php -S localhost:8000 -t public",
      "symfony server:start",
      "rails s",
      "ruby bin/rails server",
      "bundle exec rails server",
      "bundle exec puma",
      "mix phx.server",
      "deno task dev",
      "hugo server",
    ]) {
      expect(commandRole(command), command).toBe("start");
    }
  });

  it("derleyenler", () => {
    for (const command of [
      "npm run build",
      "npm run build:prod",
      "npm run build -- --configuration test",
      "npm run bundle",
      "ng build",
      "vite build",
      "dotnet build",
      "dotnet publish -c Release -p:EnvironmentName=TEST -o ../../../../Publish/Test",
      "cargo build --release",
      "docker compose build",
      "npm run lint && npm run build",
      "mvn clean package",
      ".\\mvnw.cmd install -DskipTests",
      "./gradlew build",
      "gradle clean bootJar",
      "go build",
    ]) {
      expect(commandRole(command), command).toBe("build");
    }
  });

  it("ikisi de olmayanlar: paketi yayımlamak derleme değil", () => {
    const commands = ["npm publish", "yarn publish", "cargo publish", "npm install dev", "npm test"];
    const others = ["git status", "claude", "", "dotnet test", "cargo test", "docker compose down"];
    others.push("java -version", "mvn test", "gradle clean", "go test ./...", "php artisan migrate");
    others.push("rails console", "python app.py", "pip install flask", "bundle install", "mix test");
    expect(roles([...commands, ...others])).toEqual([...commands, ...others].map(() => null));
    expect(commandRole(null)).toBe(null);
  });
});

function tab(id: string, cwd: string, lastCommand: string | null = null): TabState {
  return {
    id,
    title: id,
    customTitle: null,
    profileId: "p",
    cwd,
    createdAt: 0,
    lastActiveAt: 0,
    hasScrollback: false,
    lastCommand,
    locked: false,
  };
}

function group(id: string, defaultCwd: string | null, tabs: TabState[]): Group {
  return {
    id,
    name: id,
    color: null,
    icon: null,
    collapsed: false,
    ungrouped: false,
    favorite: false,
    defaultProfileId: null,
    defaultCwd,
    env: {},
    activeTabId: null,
    tabs,
  };
}

function port(number: number, patch: Partial<OpenPort> = {}): OpenPort {
  return {
    port: number,
    exposed: false,
    pid: number,
    process: "node",
    tabId: null,
    folder: null,
    own: false,
    system: false,
    ...patch,
  };
}

const API = "C:\\is\\Api";
const WEB = "C:\\is\\Web";
const found = (path: string, groupIds: string[], commands: string[]): FoundProject => ({
  path,
  groupIds,
  commands,
  scripts: {},
});

describe("sayfa", () => {
  const base = {
    ports: [] as OpenPort[],
    projects: [
      found(WEB, ["a"], ["npm run start", "npm run build", "npm run lint", "npm install"]),
      found(API, ["a", "b"], ["dotnet run", "dotnet watch", "dotnet build"]),
    ],
    groups: [
      group("a", null, [tab("web", WEB, "ng serve"), tab("alt", `${WEB}\\src`)]),
      group("b", null, [tab("api", "c:/is/api/", "dotnet build")]),
    ],
    activeGroupId: "a",
    running: {} as Record<string, boolean>,
    history: [] as { command: string; cwd: string | null }[],
    announced: (_tabId: string) => [] as number[],
  };

  it("sekmede açılan portlar üstte, projesiyle; projesi aşağıda bir daha yazmıyor", () => {
    const view = buildPorts({
      ...base,
      running: { web: true },
      ports: [port(1453, { tabId: "web" }), port(5432, { process: "postgres" }), port(9229, { tabId: "web" })],
    });
    expect(view.servers).toHaveLength(1);
    const [row] = view.servers;
    expect(row).toMatchObject({ tabId: "web", name: "Web", command: "ng serve", running: true });
    // 9229 Node'un hata ayıklayıcısı.
    expect([row.ports, row.helpers].map((list) => list.map((p) => p.port))).toEqual([[1453], [9229]]);
    expect(row.project?.serving).toEqual({ tabId: "web", command: "ng serve" });
    expect(view.projects.map((p) => p.name)).toEqual(["Api"]);
    expect(view.computer.map((p) => p.name)).toEqual(["PostgreSQL"]);
  });

  /** İSTEK: "uygulama ayağa kalkarken bir port'u yakalıyor onu gösteriyor gibi". */
  it("aracın açtığı rastgele port sunucununki sayılmıyor", () => {
    const helpers = [59092, 59093].map((n) => port(n, { tabId: "web", process: "dotnet" }));
    const read = (ports: OpenPort[], announced: number[] = [], running = true) => {
      const view = buildPorts({
        ...base,
        ports,
        running: { web: running },
        announced: (id) => (id === "web" ? announced : []),
      });
      expect(view.computer).toEqual([]);
      const [row] = view.servers;
      return [row.ports, row.helpers].map((list) => list.map((p) => p.port));
    };
    const at = (n: number) => port(n, { tabId: "web" });
    expect(read(helpers)).toEqual([[], [59092, 59093]]);
    expect(read([at(5159), ...helpers])).toEqual([[5159], [59092, 59093]]);
    // Sunucunun kendisi de o aralıkta: yazdığı adresten belli.
    expect(read([...helpers, at(61000)], [61000])).toEqual([[61000], [59092, 59093]]);
    // Yazılan adres küçük numaralıdan önce, yazıldığı sırayla.
    expect(read([at(5159), at(7223), at(6000)], [7223, 5159])).toEqual([[7223, 5159, 6000], []]);
    // Java'nın hata ayıklayıcısı ve DevTools uygulamadan önce açılıyor.
    expect(read([at(5005), at(35729)])).toEqual([[], [5005, 35729]]);
    expect(read([at(5005), at(8080), at(35729)], [8080])).toEqual([[8080], [5005, 35729]]);
    // O portu sunucunun kendisi yazdıysa onun; komut çalışmıyorsa hepsi görünüyor.
    expect(read([at(5005)], [5005])).toEqual([[5005], []]);
    expect(read(helpers, [], false)).toEqual([[59092, 59093], []]);
  });

  it("portu olmayan çalışan komut projenin satırında", () => {
    const view = buildPorts({ ...base, running: { web: true, api: true } });
    expect(view.projects.map((p) => [p.name, p.serving?.tabId, p.building?.tabId])).toEqual([
      ["Web", "web", undefined],
      // Yol kabuğun yazdığı biçimde: harf büyüklüğü ve ayırıcı farklı.
      ["Api", undefined, "api"],
    ]);
  });

  it("alt klasördeki sekme de projenin; portu sürecin klasörü belirliyor", () => {
    const view = buildPorts({
      ...base,
      ports: [port(1, { tabId: "alt" }), port(2, { tabId: "web", folder: API })],
    });
    expect(view.servers.map((row) => [row.name, row.project?.path])).toEqual([
      ["Web", WEB],
      ["Api", API],
    ]);
  });

  it("etkin grubun projeleri üstte; iki gruptaki proje bir kez, etkin olanın", () => {
    const names = (activeGroupId: string) =>
      buildPorts({ ...base, activeGroupId }).projects.map((p) => `${p.name}/${p.group.id}`);
    expect(names("a")).toEqual(["Web/a", "Api/a"]);
    expect(names("b")).toEqual(["Api/b", "Web/a"]);
  });

  it("klasörde kullanılmış komut dosyadakinin önünde, aynısı bir kez", () => {
    const [web] = buildPorts({
      ...base,
      history: [
        { command: "npm run build -- --configuration test", cwd: WEB },
        { command: "ng serve", cwd: "c:/is/web" },
        { command: "ng serve --port 9", cwd: API },
        { command: "ng serve", cwd: WEB },
        { command: "npm run build", cwd: WEB },
      ],
    }).projects;
    expect(web.starts).toEqual(["ng serve", "npm run start"]);
    expect(web.builds).toEqual(["npm run build -- --configuration test", "npm run build"]);
    expect(web.others).toEqual(["npm run lint", "npm install"]);
  });

  it("dışarıda çalışan projenin portu kendi satırında; sekmede de çalışıyorsa bilgisayarda", () => {
    const outside = [port(1452, { process: "Api", folder: API }), port(1455, { folder: WEB })];
    const view = buildPorts({ ...base, ports: outside });
    expect(view.projects.map((p) => p.outside.map((o) => o.port))).toEqual([[1455], [1452]]);
    expect(view.computer).toEqual([]);
    const both = buildPorts({ ...base, ports: [port(4200, { tabId: "web" }), ...outside] });
    expect(both.projects.map((p) => p.name)).toEqual(["Api"]);
    expect(both.computer.map((p) => [p.name, p.ports[0].port])).toEqual([["Web", 1455]]);
  });

  it("programın portları tek satırda, sistemin süreçleri adıyla; kapanmış sekmeninki dışarıda", () => {
    const system = { process: "svchost", system: true };
    const view = buildPorts({
      ...base,
      ports: [
        port(135, { ...system, pid: 1 }),
        port(5040, { ...system, pid: 2 }),
        port(6160, { process: "Veeam", pid: 7 }),
        port(6162, { process: "Veeam", pid: 7 }),
        port(3000, { tabId: "yok" }),
        port(5500, { process: "nterminal", own: true }),
      ],
    });
    const rows = (list: { name: string; ports: OpenPort[] }[]) =>
      list.map((row) => [row.name, ...row.ports.map((p) => p.port)]);
    expect(rows(view.system)).toEqual([["svchost", 135, 5040]]);
    expect(rows(view.computer)).toEqual([["Veeam", 6160, 6162], ["Node.js", 3000]]);
    expect(rows(view.servers)).toEqual([["", 5500]]);
  });
});

it("klasörler gruplarıyla bir kez; ana klasörün altına da bakılıyor", () => {
  const groups = [
    group("a", "C:\\is", [tab("1", "C:\\is"), tab("2", WEB)]),
    group("b", null, [tab("3", "c:/is/web")]),
  ];
  const folders = projectFolders(groups);
  expect(folders).toEqual([
    { path: "C:\\is", deep: true, groupIds: ["a"] },
    { path: WEB, deep: false, groupIds: ["a", "b"] },
  ]);
  const project = { path: WEB, commands: [], scripts: {}, sources: [0, 1] };
  expect(withGroups([project], folders)[0].groupIds).toEqual(["a", "b"]);
});
