//! Klasorlerdeki projeler ve onlari baslatan, derleyen komutlar: "Portlar ve
//! projeler" sayfasi.
//!
//! Proje, klasorun icindeki dosyalardan taniniyor (`package.json`, `*.csproj`,
//! `Cargo.toml`...). Burada hicbir komut calismiyor; hangisinin baslatmak,
//! hangisinin derlemek oldugunu arayuz ayiriyor (`lib/projects.ts`).

use crate::agents::{ask_shares, share_closed};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Project {
    pub path: String,
    /// Dosyalardan cikan komutlar; baslatanlarin ve derleyenlerin en uygunu once.
    pub commands: Vec<String>,
    /// Betik komutunun calistirdigi satir: `npm run dev` -> `vite`.
    pub scripts: BTreeMap<String, String>,
    /// Projenin bulundugu istek klasorleri (sira numaralari).
    pub sources: Vec<usize>,
}

/// Bakilacak klasor.
#[derive(Debug, Deserialize)]
pub struct Folder {
    pub path: String,
    /// Grubun ana klasoru: depo olmasa da altindaki projelere bakiliyor.
    pub deep: bool,
}

/// Alt klasorlere inme siniri: derinlik, bakilan klasor, bulunan proje.
const DEPTH: usize = 3;
const MAX_DIRS: usize = 300;
const MAX_PROJECTS: usize = 12;

/// Icinde proje aranmayan klasorler: bagimlilik ve uretim ciktisi.
const SKIP: [&str; 14] = [
    "bin", "build", "coverage", "dist", "node_modules", "obj", "out", "packages", "publish",
    "target", "vendor", "venv", "wwwroot", "__pycache__",
];

/// Klasorlerdeki projeler. Klasorun kendisi proje degilse once alt klasorleri
/// (depo kokuyse ya da grubun ana klasoruyse), sonra icinde oldugu proje.
///
/// Kapali ag sunucusundaki klasor atlaniyor: tek bir sekme Portlar'in
/// listesini 45 sn bos birakiyordu (olculdu).
pub fn scan(folders: &[Folder]) -> Vec<Project> {
    ask_shares(folders.iter().map(|folder| folder.path.as_str()));
    let mut all: Vec<Project> = Vec::new();
    for (source, folder) in folders.iter().enumerate() {
        let dir = Path::new(&folder.path);
        if share_closed(dir) {
            continue;
        }
        let mut found = below(dir, folder.deep);
        if found.is_empty() {
            found.extend(nearest(dir, 8));
        }
        for (dir, commands) in found {
            let path = shown(&dir);
            match all.iter_mut().find(|p| same_path(&p.path, &path)) {
                Some(known) => {
                    if !known.sources.contains(&source) {
                        known.sources.push(source);
                    }
                }
                None => {
                    let scripts = Files::of(&dir).scripts(&commands);
                    all.push(Project { path, commands, scripts, sources: vec![source] });
                }
            }
        }
    }
    all
}

/// Surecin projesi: calisan dosyanin ya da argumanlarin yolundan
/// (`<proje>/node_modules/..`, `<proje>/bin/Debug/..`, `<proje>/target/debug/..`),
/// yoksa calisma klasorunden.
pub fn of_process(files: &[PathBuf], cwd: Option<&Path>) -> Option<String> {
    let roots = files.iter().filter_map(|file| output_root(file));
    let mut open = roots.chain(cwd).filter(|dir| !share_closed(dir));
    let (path, _) = open.find_map(|dir| nearest(dir, 3))?;
    Some(shown(&path))
}

/// En distaki uretim ya da bagimlilik klasorunun ustu.
fn output_root(file: &Path) -> Option<&Path> {
    file.ancestors()
        .skip(1)
        .filter(|dir| {
            dir.file_name().and_then(|n| n.to_str()).is_some_and(|name| {
                ["node_modules", "bin", "target", "build", "venv", ".venv"]
                    .iter()
                    .any(|out| name.eq_ignore_ascii_case(out))
            })
        })
        .last()?
        .parent()
}

type Found = (PathBuf, Vec<String>);

/// Klasorun kendisi ya da `up` basamak icindeki en yakin ustu; depo kokunden
/// ve ev klasorunden yukari cikilmiyor.
fn nearest(dir: &Path, up: usize) -> Option<Found> {
    let home = dirs::home_dir();
    for dir in dir.ancestors().take(up) {
        if dir.parent().is_none() || home.as_deref().is_some_and(|h| h.starts_with(dir)) {
            return None;
        }
        let commands = Files::of(dir).commands();
        if !commands.is_empty() {
            return Some((dir.to_path_buf(), commands));
        }
        if dir.join(".git").exists() {
            return None;
        }
    }
    None
}

/// Klasor ve altindaki projeler, ustten alta. Projenin icine girilmiyor;
/// yalnizca `docker compose` dosyasi olan klasorun (depo koku) altina iniliyor.
fn below(root: &Path, deep: bool) -> Vec<Found> {
    let mut found = Vec::new();
    let mut level = vec![root.to_path_buf()];
    let mut looked = 0;
    for depth in 0..=DEPTH {
        let mut next = Vec::new();
        for dir in level {
            looked += 1;
            if looked > MAX_DIRS || found.len() == MAX_PROJECTS {
                return found;
            }
            let files = Files::of(&dir);
            let commands = files.commands();
            let leaf = commands.iter().any(|c| !c.starts_with(COMPOSE));
            if !commands.is_empty() {
                found.push((dir.clone(), commands));
            }
            let open = depth > 0 || deep || files.is_repo_root();
            if !leaf && open && depth < DEPTH {
                next.extend(subdirs(&dir));
            }
        }
        level = next;
    }
    found
}

fn subdirs(dir: &Path) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        // Sembolik baga girilmiyor: dongu kurabilir.
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_lowercase();
            !name.starts_with('.') && !SKIP.contains(&name.as_str())
        })
        .map(|e| e.path())
        .collect();
    dirs.sort();
    dirs
}

const COMPOSE: &str = "docker compose";

/// Klasorun dogrudan icindekiler.
struct Files<'a> {
    dir: &'a Path,
    names: Vec<String>,
}

impl<'a> Files<'a> {
    fn of(dir: &'a Path) -> Self {
        let names = std::fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .take(2000)
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        Self { dir, names }
    }

    fn has(&self, name: &str) -> bool {
        self.names.iter().any(|n| n == name)
    }

    fn ending(&self, ends: &'static [&'static str]) -> impl Iterator<Item = &String> {
        self.names.iter().filter(move |n| ends.iter().any(|end| n.ends_with(end)))
    }

    fn read(&self, name: &str) -> String {
        let bytes = std::fs::read(self.dir.join(name)).unwrap_or_default();
        String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').to_string()
    }

    fn is_repo_root(&self) -> bool {
        self.has(".git") || self.has_compose() || self.ending(&[".sln", ".slnx"]).next().is_some()
    }

    fn has_compose(&self) -> bool {
        ["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"]
            .iter()
            .any(|name| self.has(name))
    }

    fn commands(&self) -> Vec<String> {
        let mut commands = Vec::new();
        let mut add = |list: &[&str]| commands.extend(list.iter().map(|c| c.to_string()));
        if self.has("package.json") {
            self.node().iter().for_each(|c| add(&[c]));
        }
        if self.runs_dotnet() {
            add(&["dotnet run", "dotnet watch", "dotnet build", "dotnet publish -c Release"]);
        }
        // Tauri'nin crate'i ust klasordeki uygulamanin parcasi.
        if self.has("Cargo.toml") && !self.has("tauri.conf.json") && self.has_rust_binary() {
            add(&["cargo run", "cargo build", "cargo build --release", "cargo test"]);
        }
        if self.has("go.mod") && self.has("main.go") {
            add(&["go run .", "go build", "go test ./..."]);
        }
        if self.has("manage.py") {
            add(&["python manage.py runserver", "python manage.py migrate"]);
        }
        self.jvm().iter().for_each(|c| add(&[c]));
        self.python().iter().for_each(|c| add(&[c]));
        if self.has("artisan") {
            add(&["php artisan serve", "php artisan migrate"]);
        }
        if self.has("Gemfile") && self.dir.join("bin/rails").is_file() {
            add(&["ruby bin/rails server", "ruby bin/rails db:migrate"]);
        }
        if self.has_compose() {
            add(&["docker compose up", "docker compose build", "docker compose down"]);
        }
        commands
    }

    /// Uygulama baslatan Maven ve Gradle projeleri. Yalnizca modulleri toplayan
    /// ust proje sayilmiyor: baslatilamiyor, altindakiler araniyor.
    fn jvm(&self) -> Vec<String> {
        let has = |text: &str, mark: &str| text.contains(mark);
        let pom = self.read("pom.xml");
        let maven = match () {
            _ if has(&pom, "<packaging>pom") => None,
            _ if has(&pom, "spring-boot-maven-plugin") => Some("spring-boot:run"),
            _ if has(&pom, "quarkus-maven-plugin") => Some("quarkus:dev"),
            _ => None,
        };
        if let Some(start) = maven {
            let mvn = self.wrapper("mvnw", "mvnw.cmd", "mvn");
            return [start, "package", "test"].iter().map(|c| format!("{mvn} {c}")).collect();
        }
        let gradle = ["build.gradle", "build.gradle.kts"].map(|name| self.read(name)).concat();
        // `apply false`: surum ustte yaziliyor, eklenti alt projelerde.
        let applies = |plugin: &str| {
            gradle.lines().any(|line| has(line, plugin) && !has(line, "apply false"))
        };
        let start = match () {
            _ if applies("org.springframework.boot") => "bootRun",
            _ if applies("io.quarkus") => "quarkusDev",
            _ if ["'application'", "\"application\""].iter().any(|p| applies(p))
                || gradle.lines().any(|line| line.trim() == "application") =>
            {
                "run"
            }
            _ => return Vec::new(),
        };
        let gradle = self.wrapper("gradlew", "gradlew.bat", "gradle");
        [start, "build", "test"].iter().map(|c| format!("{gradle} {c}")).collect()
    }

    /// Projenin kendi araci, kendisinde ya da ust projesinde; yoksa kurulu olan.
    fn wrapper(&self, unix: &str, windows: &str, installed: &str) -> String {
        let (name, sep) = if cfg!(windows) { (windows, '\\') } else { (unix, '/') };
        let up = self.dir.ancestors().take(4).position(|dir| dir.join(name).is_file());
        match up {
            Some(0) => format!(".{sep}{name}"),
            Some(up) => format!("{}{name}", format!("..{sep}").repeat(up)),
            None => installed.to_string(),
        }
    }

    /// Flask ve FastAPI; komut uygulamanin bilinen adina (`app`) bakiyor.
    fn python(&self) -> Vec<String> {
        let calls = |file: &str, framework: &str| {
            self.read(file).lines().any(|line| {
                line.strip_prefix("app")
                    .and_then(|rest| rest.trim_start().strip_prefix('='))
                    .is_some_and(|value| value.trim_start().starts_with(framework))
            })
        };
        for module in ["app", "main"] {
            let file = format!("{module}.py");
            if !self.has(&file) {
                continue;
            }
            if calls(&file, "FastAPI(") {
                return vec![format!("python -m uvicorn {module}:app --reload")];
            }
            if calls(&file, "Flask(") {
                return vec![format!("python -m flask --app {module} run")];
            }
        }
        Vec::new()
    }

    fn package(&self) -> Value {
        serde_json::from_str(&self.read("package.json")).unwrap_or_default()
    }

    fn scripts(&self, commands: &[String]) -> BTreeMap<String, String> {
        let package = self.package();
        let body = |command: &String| {
            let (_, name) = command.split_once(" run ")?;
            Some((command.clone(), package["scripts"][name].as_str()?.to_string()))
        };
        commands.iter().filter_map(body).collect()
    }

    /// `package.json` betikleri. Baslatan ya da derleyen betigi yoksa bos:
    /// yalnizca arac ayari tasiyan bir dosya.
    fn node(&self) -> Vec<String> {
        let package = self.package();
        let Some(scripts) = package["scripts"].as_object() else {
            return Vec::new();
        };
        let body = |name: &str| scripts.get(name).and_then(Value::as_str).unwrap_or_default();
        let first = if prefers_dev(body("start"), body("dev")) { "dev" } else { "start" };
        // Betik adi komuta giriyor ve dosya yabanci bir depodan gelebilir.
        let mut names: Vec<&String> = scripts.keys().filter(|name| is_plain(name)).collect();
        names.sort_by_key(|name| match name.as_str() {
            name if name == first => 0,
            "start" | "dev" => 1,
            "serve" => 2,
            "build" => 3,
            _ => 4,
        });
        let runs = |name: &String| {
            let base = name.split(':').next().unwrap_or_default();
            ["start", "dev", "serve", "build", "bundle"].contains(&base)
        };
        if !names.iter().any(|name| runs(name)) {
            return Vec::new();
        }
        let manager = self.package_manager(&package);
        let mut commands: Vec<String> =
            names.iter().map(|name| format!("{manager} run {name}")).collect();
        commands.push(format!("{manager} install"));
        commands
    }

    /// `packageManager` alani, yoksa kilit dosyasi; tek depoda kilit ustte.
    fn package_manager(&self, package: &Value) -> &'static str {
        const LOCKS: [(&str, &str); 5] = [
            ("pnpm-lock.yaml", "pnpm"),
            ("yarn.lock", "yarn"),
            ("bun.lock", "bun"),
            ("bun.lockb", "bun"),
            ("package-lock.json", "npm"),
        ];
        let named = package["packageManager"].as_str().and_then(|v| v.split('@').next());
        let locked = || {
            self.dir
                .ancestors()
                .take(4)
                .find_map(|dir| LOCKS.iter().find(|(file, _)| dir.join(file).is_file()))
        };
        LOCKS
            .iter()
            .find(|(_, manager)| Some(*manager) == named)
            .or_else(locked)
            .map_or("npm", |(_, manager)| manager)
    }

    /// Klasorde calistirilabilen TEK bir .NET projesi var.
    fn runs_dotnet(&self) -> bool {
        let mut projects = self.ending(&[".csproj", ".fsproj"]);
        let (Some(name), None) = (projects.next(), projects.next()) else {
            return false;
        };
        let text = self.read(name);
        let sdk = |name: &str| text.contains(&format!("Sdk=\"Microsoft.NET.Sdk{name}\""));
        !text.contains("Microsoft.NET.Test.Sdk")
            && (sdk(".Web")
                || sdk(".Worker")
                || sdk(".BlazorWebAssembly")
                || (sdk("") && ["<OutputType>Exe", "<OutputType>WinExe"].iter().any(|t| text.contains(t))))
    }

    fn has_rust_binary(&self) -> bool {
        self.dir.join("src/main.rs").is_file() || self.read("Cargo.toml").contains("[[bin]]")
    }
}

/// `dev` gelistirme sunucusu, `start` yayina hazir ciktiyi calistiriyor
/// (Next.js, Express). Angular ve CRA'da `start` gelistirme sunucusunun kendisi.
fn prefers_dev(start: &str, dev: &str) -> bool {
    const BUILT: [&str; 10] = [
        "next start", "nuxt start", "nuxi start", "remix-serve", "vite preview", "serve -s",
        "NODE_ENV=production", "node dist", "node build", "node .output",
    ];
    const WATCHES: [&str; 4] = ["nodemon", "--watch", "tsx watch", "ts-node-dev"];
    let has = |text: &str, marks: &[&str]| marks.iter().any(|mark| text.contains(mark));
    !dev.is_empty() && (start.is_empty() || has(start, &BUILT) || has(dev, &WATCHES))
}

/// Kabukta anlami olan karakteri yok.
fn is_plain(name: &str) -> bool {
    !name.starts_with('-')
        && !name.is_empty()
        && name.chars().all(|c| c.is_ascii_alphanumeric() || ":_-./".contains(c))
}

/// Windows'un `\\?\` on eki olmadan.
fn shown(path: &Path) -> String {
    let text = path.to_string_lossy();
    text.strip_prefix(r"\\?\").unwrap_or(&text).trim_end_matches(['/', '\\']).to_string()
}

fn same_path(a: &str, b: &str) -> bool {
    if cfg!(windows) {
        a.replace('/', "\\").eq_ignore_ascii_case(&b.replace('/', "\\"))
    } else {
        a == b
    }
}

#[cfg(test)]
#[path = "projects_tests.rs"]
mod tests;
