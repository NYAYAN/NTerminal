//! Projelerin klasordeki dosyalardan taninmasi.

use super::*;
use std::sync::atomic::{AtomicU32, Ordering};

static COUNTER: AtomicU32 = AtomicU32::new(0);

/// Silinen gecici klasor.
struct Dir(PathBuf);

impl Dir {
    fn new(files: &[(&str, &str)]) -> Self {
        let n = COUNTER.fetch_add(1, Ordering::SeqCst);
        let root = std::env::temp_dir().join(format!("nterminal-projects-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let dir = Self(root);
        for (rel, body) in files {
            let path = dir.0.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, body).unwrap();
        }
        dir
    }

    fn folder(&self, rel: &str, deep: bool) -> Folder {
        Folder { path: shown(&self.0.join(rel)), deep }
    }

    /// Bulunanlar: kokten sonraki yol ve ilk komut.
    fn found(&self, folders: &[Folder]) -> Vec<(String, String, Vec<usize>)> {
        let root = shown(&self.0);
        scan(folders)
            .into_iter()
            .map(|p| {
                let rel = p.path[root.len()..].replace('\\', "/").trim_start_matches('/').to_string();
                (rel, p.commands[0].clone(), p.sources)
            })
            .collect()
    }

    fn commands(files: &[(&str, &str)]) -> Vec<String> {
        let dir = Self::new(files);
        scan(&[dir.folder("", false)]).pop().map(|p| p.commands).unwrap_or_default()
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn package(scripts: &str) -> String {
    format!("{{\"scripts\": {{{scripts}}}}}")
}

/// Panelde "dev" yaninda "vite" yaziyor; betik olmayan komutun satiri yok.
#[test]
fn a_script_command_carries_the_line_it_runs() {
    let package = package(r#""dev": "vite", "build": "tsc -b && vite build", "kotu ad": "x""#);
    let dir = Dir::new(&[("package.json", &package), ("compose.yaml", "")]);
    let project = scan(&[dir.folder("", false)]).remove(0);
    let scripts: Vec<_> = project.scripts.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    assert_eq!(scripts, [("npm run build", "tsc -b && vite build"), ("npm run dev", "vite")]);
    assert!(project.commands.contains(&"npm install".to_string()));
}

const WEB: &str = r#"<Project Sdk="Microsoft.NET.Sdk.Web"></Project>"#;
const LIBRARY: &str = r#"<Project Sdk="Microsoft.NET.Sdk"></Project>"#;

#[test]
fn node_betikleri_baslatan_ve_derleyen_onde() {
    let angular = package(r#""lint": "x", "build:test": "x", "build": "x", "serve": "ng serve", "start": "ng serve""#);
    assert_eq!(
        Dir::commands(&[("package.json", &angular)]),
        ["npm run start", "npm run serve", "npm run build", "npm run build:test", "npm run lint", "npm install"]
    );
    let first = |scripts: &str| Dir::commands(&[("package.json", &package(scripts))]).swap_remove(0);
    // `start` yayin ciktisini calistiriyorsa gelistirme sunucusu `dev`.
    assert_eq!(first(r#""start": "next start", "dev": "next dev""#), "npm run dev");
    assert_eq!(first(r#""start": "node server.js", "dev": "nodemon server.js""#), "npm run dev");
    assert_eq!(first(r#""start": "node scripts/run.mjs dev", "dev": "vite""#), "npm run start");
    assert_eq!(first(r#""preview": "vite preview", "dev": "vite""#), "npm run dev");
}

#[test]
fn paket_yoneticisi_alandan_ya_da_kilit_dosyasindan() {
    let dev = package(r#""dev": "vite""#);
    let first = |files: &[(&str, &str)]| Dir::commands(files).swap_remove(0);
    assert_eq!(first(&[("package.json", &dev), ("pnpm-lock.yaml", "")]), "pnpm run dev");
    assert_eq!(first(&[("package.json", &dev), ("yarn.lock", "")]), "yarn run dev");
    let bun = r#"{"packageManager": "bun@1.2.0", "scripts": {"dev": "vite"}}"#;
    assert_eq!(first(&[("package.json", bun), ("package-lock.json", "")]), "bun run dev");
    // Tek depoda kilit dosyasi ustte.
    let dir = Dir::new(&[("yarn.lock", ""), ("apps/web/package.json", &dev)]);
    assert_eq!(dir.found(&[dir.folder("apps/web", false)])[0].1, "yarn run dev");
}

#[test]
fn kabukta_anlami_olan_betik_adi_atlaniyor() {
    // Klonlanan bir deponun betik adi, dugmeye basinca kosan komuta giriyor.
    for name in ["dev; calc", "dev && x", "$(x)", "`x`", "dev|x", "-x", "dev x", "dev\\nx"] {
        let scripts = format!("\"{name}\": \"x\", \"build\": \"x\"");
        let commands = Dir::commands(&[("package.json", &package(&scripts))]);
        assert_eq!(commands, ["npm run build", "npm install"], "{name}");
    }
}

#[test]
fn yalnizca_calisan_net_projesi() {
    let runs = |text: &str| Dir::commands(&[("Uygulama.csproj", text)]).first().cloned();
    let sdk = |sdk: &str, body: &str| format!("<Project Sdk=\"{sdk}\">{body}</Project>");
    let exe = "<PropertyGroup><OutputType>Exe</OutputType></PropertyGroup>";
    for text in [WEB.to_string(), sdk("Microsoft.NET.Sdk.Worker", ""), sdk("Microsoft.NET.Sdk", exe)] {
        assert_eq!(runs(&text).as_deref(), Some("dotnet run"), "{text}");
    }
    let test = format!("{exe}<PackageReference Include=\"Microsoft.NET.Test.Sdk\" />");
    // Eski bicimli proje `dotnet run` ile calismiyor.
    let old = format!("<Project ToolsVersion=\"15.0\">{exe}</Project>");
    for text in [LIBRARY.to_string(), sdk("Microsoft.NET.Sdk", &test), old] {
        assert_eq!(runs(&text), None, "{text}");
    }
}

#[test]
fn oteki_projeler() {
    let first = |files: &[(&str, &str)]| Dir::commands(files).first().cloned().unwrap_or_default();
    assert_eq!(first(&[("Cargo.toml", "[package]"), ("src/main.rs", "")]), "cargo run");
    assert_eq!(first(&[("Cargo.toml", "[package]\n[[bin]]")]), "cargo run");
    assert_eq!(first(&[("Cargo.toml", "[package]"), ("src/lib.rs", "")]), "");
    assert_eq!(first(&[("go.mod", ""), ("main.go", "")]), "go run .");
    assert_eq!(first(&[("manage.py", "")]), "python manage.py runserver");
    assert_eq!(first(&[("docker-compose.yml", "")]), "docker compose up");
    assert_eq!(first(&[("artisan", "")]), "php artisan serve");
    assert_eq!(first(&[("Gemfile", ""), ("bin/rails", "")]), "ruby bin/rails server");
    assert_eq!(first(&[("Gemfile", "")]), "");
}

#[test]
fn java_projeleri() {
    let first = |files: &[(&str, &str)]| Dir::commands(files).first().cloned().unwrap_or_default();
    let spring = "<plugin><artifactId>spring-boot-maven-plugin</artifactId></plugin>";
    assert_eq!(
        Dir::commands(&[("pom.xml", spring)]),
        ["mvn spring-boot:run", "mvn package", "mvn test"]
    );
    assert_eq!(first(&[("pom.xml", "quarkus-maven-plugin")]), "mvn quarkus:dev");
    // Kitaplik ve yalnizca modulleri toplayan ust proje baslatilamiyor.
    assert_eq!(first(&[("pom.xml", "<project/>")]), "");
    assert_eq!(first(&[("pom.xml", &format!("<packaging>pom</packaging>{spring}"))]), "");
    let (own, up) = if cfg!(windows) {
        (".\\gradlew.bat", "..\\gradlew.bat")
    } else {
        ("./gradlew", "../gradlew")
    };
    let wrapper = if cfg!(windows) { "gradlew.bat" } else { "gradlew" };
    for (file, text, task) in [
        ("build.gradle", "plugins {\n  id 'org.springframework.boot' version '3.4.0'\n}", "bootRun"),
        ("build.gradle.kts", "plugins {\n  id(\"io.quarkus\")\n}", "quarkusDev"),
        ("build.gradle.kts", "plugins {\n  application\n}", "run"),
        ("build.gradle", "plugins {\n  id 'application'\n}", "run"),
    ] {
        assert_eq!(first(&[(file, text)]), format!("gradle {task}"), "{text}");
        assert_eq!(first(&[(file, text), (wrapper, "")]), format!("{own} {task}"), "{text}");
    }
    // Surumu ustte, eklentisi alt projede: baslatilan alttaki, araci usttekiyle.
    let root = "plugins {\n  id 'org.springframework.boot' version '3.4.0' apply false\n}";
    let dir = Dir::new(&[
        ("build.gradle", root),
        (wrapper, ""),
        ("api/build.gradle", "plugins {\n  id 'org.springframework.boot'\n}"),
    ]);
    let found = scan(&[dir.folder("", true)]);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].commands[0], format!("{up} bootRun"));
}

#[test]
fn python_web_projeleri() {
    let first = |files: &[(&str, &str)]| Dir::commands(files).first().cloned().unwrap_or_default();
    let flask = "from flask import Flask\n\napp = Flask(__name__)\n";
    assert_eq!(first(&[("app.py", flask)]), "python -m flask --app app run");
    let fast = "app = FastAPI(title=\"x\")\n";
    assert_eq!(first(&[("main.py", fast)]), "python -m uvicorn main:app --reload");
    assert_eq!(first(&[("main.py", "def create():\n    app = Flask(__name__)\n")]), "");
    assert_eq!(first(&[("app.py", "print('FastAPI(')")]), "");
}

#[test]
fn depo_kokunun_altindaki_projeler() {
    let dev = package(r#""dev": "vite""#);
    let dir = Dir::new(&[
        (".git/HEAD", ""),
        ("docker-compose.yml", ""),
        ("backend/src/Survey.Api/Survey.Api.csproj", WEB),
        ("backend/src/Survey.Core/Survey.Core.csproj", LIBRARY),
        ("frontend/package.json", &dev),
        ("frontend/icteki/package.json", &dev),
        ("frontend/node_modules/x/package.json", &dev),
        ("node_modules/y/package.json", &dev),
        (".gizli/package.json", &dev),
    ]);
    let found = dir.found(&[dir.folder("", false), dir.folder("frontend/src", false)]);
    assert_eq!(
        found,
        [
            (String::new(), "docker compose up".into(), vec![0]),
            // Ikinci klasorde (yok; ustundeki proje) ayni proje: tek satir.
            ("frontend".into(), "npm run dev".into(), vec![0, 1]),
            ("backend/src/Survey.Api".into(), "dotnet run".into(), vec![0]),
        ]
    );
}

#[test]
fn depo_olmayan_klasorun_altina_yalnizca_grubun_ana_klasoruyse_iniliyor() {
    let dev = package(r#""dev": "vite""#);
    let dir = Dir::new(&[("a/package.json", &dev), ("b/c/package.json", &dev)]);
    assert_eq!(dir.found(&[dir.folder("", false)]), []);
    let names: Vec<_> = dir.found(&[dir.folder("", true)]).into_iter().map(|p| p.0).collect();
    assert_eq!(names, ["a", "b/c"]);
}

#[test]
fn projenin_icindeki_klasor_projeyi_buluyor_deponun_disina_cikmiyor() {
    let dir = Dir::new(&[
        ("package.json", &package(r#""dev": "vite""#)),
        ("src/app/x.ts", ""),
        ("src-tauri/Cargo.toml", "[package]"),
        ("src-tauri/src/main.rs", ""),
        ("src-tauri/tauri.conf.json", "{}"),
        ("baska/.git/HEAD", ""),
        ("baska/docs/x.md", ""),
    ]);
    for rel in ["src/app", "src-tauri"] {
        assert_eq!(dir.found(&[dir.folder(rel, false)])[0].0, "", "{rel}");
    }
    assert_eq!(dir.found(&[dir.folder("baska/docs", false)]), []);
}

#[test]
fn surecin_projesi_calisan_dosyadan() {
    let dir = Dir::new(&[
        ("web/package.json", &package(r#""start": "ng serve""#)),
        ("Api/Api.csproj", WEB),
        ("npm/node_modules/@angular/cli/bin/ng.js", ""),
    ]);
    let of = |rel: &str| of_process(&[PathBuf::from("node"), dir.0.join(rel)], None);
    let expected = |rel: &str| Some(shown(&dir.0.join(rel)));
    assert_eq!(of("web/node_modules/@angular/cli/bin/ng.js"), expected("web"));
    // Pakette ic ice `node_modules`: en distaki.
    assert_eq!(of("web/node_modules/a/node_modules/b/x.js"), expected("web"));
    assert_eq!(of("Api/bin/Debug/net8.0/Api.exe"), expected("Api"));
    // Genel kurulum bir proje degil.
    assert_eq!(of("npm/node_modules/@angular/cli/bin/ng.js"), None);
    assert_eq!(of_process(&[], Some(&dir.0.join("web/src"))), expected("web"));
}

/// HATA: kapali sunucudaki tek bir sekme Portlar'in listesini 45 sn bos
/// birakiyordu. Adresler belgeler icin ayrilmis (RFC 5737), orada kimse yok.
#[test]
#[cfg(windows)]
fn kapali_sunucudaki_klasor_listeyi_bekletmiyor() {
    let dir = Dir::new(&[("package.json", &package(r#""dev": "vite""#))]);
    let closed = |path: &str| Folder { path: path.into(), deep: true };
    let start = std::time::Instant::now();
    let found = dir.found(&[
        closed(r"\\192.0.2.8\pay\Proje"),
        closed("//192.0.2.9/pay"),
        dir.folder("", false),
    ]);
    assert_eq!(found, [(String::new(), "npm run dev".to_string(), vec![2])]);
    let api = PathBuf::from(r"\\192.0.2.8\pay\Proje\bin\Debug\Api.exe");
    assert_eq!(of_process(&[api], None), None);
    assert!(start.elapsed() < std::time::Duration::from_secs(15), "{:?} surdu", start.elapsed());
}
