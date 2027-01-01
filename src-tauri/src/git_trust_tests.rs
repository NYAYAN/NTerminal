//! Güven kapısının birim ve uçtan uca denetimleri.
//!
//! Allowlist ve sınıflandırma saf fonksiyonlar (metinle test edilir); değerlendirme
//! gerçek bir depo kurup yerel ayara tanımlar yazarak denetlenir.

use super::*;
use std::process::Command;

// --------------------------------------------------------------- allowlist

#[test]
fn zararsiz_anahtarlar_kabul() {
    assert!(key_allowed("core", "filemode"));
    assert!(key_allowed("core", "autocrlf"));
    assert!(key_allowed("core", "repositoryformatversion"));
    assert!(key_allowed("branch", "remote"));
    assert!(key_allowed("remote", "url"));
    assert!(key_allowed("remote", "fetch"));
    assert!(key_allowed("user", "email"));
    assert!(key_allowed("diff", "algorithm"));
    assert!(key_allowed("submodule", "url"));
    // Tüm bölüm güvenli sayılanlar:
    assert!(key_allowed("color", "ui"));
    assert!(key_allowed("gc", "auto"));
    assert!(key_allowed("status", "showuntrackedfiles"));
}

#[test]
fn program_calistiran_anahtarlar_reddedilir() {
    assert!(!key_allowed("core", "fsmonitor"));
    assert!(!key_allowed("core", "sshcommand"));
    assert!(!key_allowed("core", "hookspath"));
    assert!(!key_allowed("core", "pager"));
    assert!(!key_allowed("core", "editor"));
    assert!(!key_allowed("core", "worktree"));
    assert!(!key_allowed("diff", "external"));
    assert!(!key_allowed("diff", "textconv"));
    assert!(!key_allowed("diff", "command"));
    assert!(!key_allowed("filter", "process"));
    assert!(!key_allowed("filter", "clean"));
    assert!(!key_allowed("submodule", "update")); // !komut biçimi
    assert!(!key_allowed("merge", "driver"));
    assert!(!key_allowed("log", "showsignature"));
    assert!(!key_allowed("include", "path"));
    assert!(!key_allowed("includeif", "path"));
    assert!(!key_allowed("extensions", "partialclone"));
    assert!(!key_allowed("gpg", "program"));
    assert!(!key_allowed("credential", "helper"));
}

#[test]
fn siniflandirma_yalnizca_kotuleri_verir() {
    let entries = vec![
        ("core.filemode".to_string(), "true".to_string()),
        ("remote.origin.url".to_string(), "x".to_string()),
        ("core.fsmonitor".to_string(), "evil".to_string()),
        ("filter.lfs.process".to_string(), "git-lfs".to_string()),
        ("branch.main.remote".to_string(), "origin".to_string()),
    ];
    let bad = classify(&entries);
    assert_eq!(bad, vec!["core.fsmonitor".to_string(), "filter.lfs.process".to_string()]);
}

#[test]
fn siniflandirma_temiz_depoda_bos() {
    let entries = vec![
        ("core.repositoryformatversion".to_string(), "0".to_string()),
        ("core.bare".to_string(), "false".to_string()),
        ("user.email".to_string(), "x@y".to_string()),
        ("remote.origin.url".to_string(), "https://x".to_string()),
    ];
    assert!(classify(&entries).is_empty());
}

#[test]
fn siniflandirma_altbolum_buyuk_harfi_onemsemez() {
    // Altbölüm (filtre adı) serbest; bölüm+son anahtar küçük harf eşleşir.
    let entries = vec![("filter.Medya.process".to_string(), "x".to_string())];
    let bad = classify(&entries);
    assert_eq!(bad, vec!["filter.Medya.process".to_string()]);
}

#[test]
fn hookspath_yerel_deger_guvenli() {
    // `core.hooksPath` yerel bir yola işaret ediyorsa güvenli: okuma yolu kanca
    // çalıştırmıyor, Husky/pre-commit gibi yaygın kurulumlar gereksiz soru
    // çıkarmasın. (key_allowed hâlâ reddeder; incelik classify'da, değere bakarak.)
    let entries = vec![
        ("core.filemode".to_string(), "true".to_string()),
        ("core.hooksPath".to_string(), ".husky/_".to_string()),
    ];
    assert!(classify(&entries).is_empty(), "{:?}", classify(&entries));
}

#[test]
fn hookspath_ag_degeri_duraklatir() {
    // Değeri ağ (UNC) konumuysa yine duraklat.
    let entries = vec![("core.hooksPath".to_string(), "//saldirgan/pay/hooks".to_string())];
    assert_eq!(classify(&entries), vec!["core.hooksPath".to_string()]);
    // Ters bölülü UNC de.
    let entries = vec![("core.hooksPath".to_string(), r"\\saldirgan\pay\hooks".to_string())];
    assert_eq!(classify(&entries), vec!["core.hooksPath".to_string()]);
}

#[test]
fn refstorage_degeri_denetleniyor() {
    // `extensions.refStorage` yalnız bilinen yerel biçimlerde güvenli.
    // git config section+anahtarı küçük harfe indirir; değer korunur.
    assert!(classify(&[("extensions.refstorage".to_string(), "files".to_string())]).is_empty());
    assert!(classify(&[("extensions.refstorage".to_string(), "reftable".to_string())]).is_empty());
    // `files://<ağ>` gibi bir URL dalları AĞDAN okutur → duraklat.
    let bad = classify(&[("extensions.refstorage".to_string(), "files:///saldirgan/pay".to_string())]);
    assert_eq!(bad, vec!["extensions.refstorage".to_string()]);
    // Bilinmeyen biçim de → duraklat (ileride gelecek bir depolama güvenli sayılmasın).
    assert!(!classify(&[("extensions.refstorage".to_string(), "acayip".to_string())]).is_empty());
}

#[test]
fn gc_ve_blame_program_yuvalari_reddedilir() {
    // Bu iki bölüm "tümü güvenli" değil; içlerindeki program /
    // dosya-yolu yuvaları anahtar anahtar reddediliyor, gerisi güvenli.
    assert!(key_allowed("gc", "auto"));
    assert!(key_allowed("gc", "pruneexpire"));
    assert!(!key_allowed("gc", "recentobjectshook")); // PROGRAM çalıştırır
    assert!(key_allowed("blame", "date"));
    assert!(key_allowed("blame", "showemail"));
    assert!(!key_allowed("blame", "ignorerevsfile")); // dosya yolu (UNC olabilir)
}

#[test]
fn arac_anahtarlari_gereksiz_soru_cikarmiyor() {
    // Yaygın araçların (Git LFS, VS Code, gh, git-flow, TortoiseGit…) yazdığı,
    // program çalıştırmayan anahtarlar artık zararsız sayılıyor; bunlar olmadan
    // kullanıcının depolarının çoğu gereksiz "güveniyor musunuz?" çıkarıyordu.
    // Git LFS:
    assert!(key_allowed("lfs", "repositoryformatversion"));
    assert!(key_allowed("lfs", "access")); // lfs.<url>.access
    assert!(key_allowed("lfs", "locksverify"));
    // Tireli anahtar: git'in kendi branch/remote anahtarlarında tire yok, tireli
    // olanları araçlar yazıyor (VS Code, gh, GitKraken).
    assert!(key_allowed("branch", "vscode-merge-base"));
    assert!(key_allowed("branch", "gk-merge-base"));
    assert!(key_allowed("remote", "gh-resolved"));
    assert!(key_allowed("remote", "github-pr-owner-number"));
    // core / merge / diff eklemeleri:
    assert!(key_allowed("core", "whitespace"));
    assert!(key_allowed("core", "sharedrepository"));
    assert!(key_allowed("merge", "renormalize"));
    assert!(key_allowed("merge", "tool")); // yalnız ARAÇ ADI (komut mergetool.*.cmd'te)
    assert!(key_allowed("diff", "tool"));
    assert!(key_allowed("gpg", "format"));
    assert!(key_allowed("http", "postbuffer"));
    assert!(key_allowed("credential", "usehttppath"));
    assert!(key_allowed("receive", "denycurrentbranch"));
    assert!(key_allowed("extensions", "relativeworktrees"));
    // Tümü güvenli araç bölümleri:
    assert!(key_allowed("gitflow", "anything"));
    assert!(key_allowed("tgit", "icon"));
    assert!(key_allowed("bugtraq", "url"));
    assert!(key_allowed("gui", "diffcontext"));
    assert!(key_allowed("maintenance", "strategy"));
    assert!(key_allowed("i18n", "commitencoding"));
    assert!(key_allowed("worktree", "guessremote"));
    // Takma ad yerleşik bir komutun yerine geçemiyor; iç sunucularda sslVerify kapalı olabiliyor.
    assert!(key_allowed("alias", "co"));
    assert!(key_allowed("http", "sslverify"));
}

#[test]
fn eklemeler_tehlikeli_yuvalari_acmiyor() {
    // Genişletilmiş beyaz liste program/ağ yuvalarını AÇMAMALI.
    assert!(!key_allowed("lfs", "path")); // lfs.customtransfer.<ad>.path → PROGRAM
    assert!(!key_allowed("lfs", "args"));
    assert!(!key_allowed("lfs", "standalonetransferagent"));
    assert!(!key_allowed("guitool", "cmd")); // `gui` güvenli ama `guitool` AYRI bölüm
    assert!(!key_allowed("gpg", "program"));
    assert!(!key_allowed("http", "proxy")); // ağ yönlendirmesi
    assert!(!key_allowed("http", "sslcainfo")); // dosya yolu (UNC olabilir)
    assert!(!key_allowed("credential", "helper")); // PROGRAM
    assert!(!key_allowed("merge", "driver")); // özel birleştirme PROGRAMI
    // Tireli kural YALNIZ branch/remote'a özgü; başka bölümde tire serbest geçmesin.
    assert!(!key_allowed("core", "some-evil-hook"));
}

#[test]
fn fsmonitor_degeri_denetleniyor() {
    // `core.fsmonitor` BOOL (true/false/boş) ise dahili daemon ya da
    // kapalı — zararsız; git-lfs/VS Code bunu yazıyor, gereksiz soru çıkarıyordu.
    // Bir YOL/PROGRAM ise hook çalıştırır → duraklat.
    assert!(classify(&[("core.fsmonitor".to_string(), "true".to_string())]).is_empty());
    assert!(classify(&[("core.fsmonitor".to_string(), "false".to_string())]).is_empty());
    assert!(classify(&[("core.fsmonitor".to_string(), String::new())]).is_empty());
    let bad = classify(&[("core.fsmonitor".to_string(), "/usr/local/bin/fsmonitor-watchman".to_string())]);
    assert_eq!(bad, vec!["core.fsmonitor".to_string()]);
    // key_allowed hâlâ reddeder; incelik classify'da değere bakarak.
    assert!(!key_allowed("core", "fsmonitor"));
}

#[test]
fn lfs_ve_vscode_depoyu_duraklatmiyor() {
    // Git LFS ve VS Code'un yazdığı anahtarlar çoğu depoda var; soru çıkarmamalı.
    let repo = temp_repo("lfs-vscode");
    git(&repo, &["config", "lfs.repositoryformatversion", "0"]);
    git(&repo, &["config", "branch.main.vscode-merge-base", "origin/main"]);
    git(&repo, &["config", "core.fsmonitor", "true"]);
    let tf = trust_file(&repo);
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted);
    temizle(&repo);
}

// --------------------------------------------------------------- ayrıştırma

#[test]
fn config_z_cozumleniyor() {
    let raw = b"core.filemode\ntrue\0core.bare\0user.email\nx@y\0";
    let got = parse_config_z(raw);
    assert_eq!(
        got,
        vec![
            ("core.filemode".to_string(), "true".to_string()),
            ("core.bare".to_string(), String::new()), // değersiz bool
            ("user.email".to_string(), "x@y".to_string()),
        ]
    );
}

// --------------------------------------------------------------- uçtan uca

#[test]
fn temiz_depo_guvenli() {
    let repo = temp_repo("temiz");
    let tf = trust_file(&repo);
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted);
    temizle(&repo);
}

#[test]
fn depo_yoksa_ya_da_belirsizse_git_baslamiyor() {
    // "Depo bulamadım, koşabilir" demek, git'in gördüğü bir depoyu onaylamak olurdu.
    let root = tek_klasor("depodegil");
    std::fs::create_dir_all(&root).unwrap();
    let tf = trust_file(&root);
    assert_eq!(evaluate_with(&yol(&root), &tf), Trust::NoRepo);
    std::fs::write(root.join(".git"), "gitdir:  garip\n").unwrap();
    assert_eq!(evaluate_with(&yol(&root), &tf), Trust::NoRepo);
    assert!(!allowed(&yol(&root)));
    temizle(&root);
}

#[test]
fn okunamayan_ayar_duraklatir() {
    let repo = temp_repo("bozuk-ayar");
    std::fs::write(repo.join(".git/config"), "[core\n").unwrap();
    assert_eq!(evaluate_with(&yol(&repo), &trust_file(&repo)), Trust::Paused(vec![UNREADABLE.into()]));
    temizle(&repo);
}

#[test]
fn zamani_korunarak_degisen_ayar_yeniden_okunuyor() {
    let repo = temp_repo("ayni-zaman");
    let tf = trust_file(&repo);
    let config = repo.join(".git/config");
    let once = std::fs::metadata(&config).unwrap().modified().unwrap();
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted);

    let mut text = std::fs::read_to_string(&config).unwrap();
    text.push_str("[filter \"f\"]\n\tclean = kotu\n");
    std::fs::write(&config, text).unwrap();
    std::fs::File::options().write(true).open(&config).unwrap().set_modified(once).unwrap();
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Paused(vec!["filter.f.clean".into()]));
    temizle(&repo);
}

#[cfg(windows)]
#[test]
fn indirilmis_arsivden_cikan_depo_bir_kez_soruluyor() {
    let repo = temp_repo("indirilmis");
    let tf = trust_file(&repo);
    // Gezgin'in arşivden çıkardığı her dosyaya koyduğu işaret.
    std::fs::write(repo.join(".git/HEAD:Zone.Identifier"), "[ZoneTransfer]\r\nZoneId=3\r\n").unwrap();
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Paused(vec![DOWNLOADED.into()]));
    guven(&repo, &tf);
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted);
    temizle(&repo);
}

#[test]
fn kismi_klonun_uzagi_ag_klasoruyse_duraklatir() {
    let repo = temp_repo("promisor");
    let tf = trust_file(&repo);
    let dene = |url: &str| {
        git(&repo, &["config", "remote.origin.url", url]);
        evaluate_with(&yol(&repo), &tf)
    };
    // Sıradan klonda uzak adres kendiliğinden kullanılmıyor.
    assert_eq!(dene("//sunucu.invalid/pay/depo.git"), Trust::Trusted);
    git(&repo, &["config", "remote.origin.promisor", "true"]);
    for ag in ["//sunucu.invalid/pay/depo.git", "file://sunucu.invalid/pay/depo.git", "file:////sunucu.invalid/pay/d.git"] {
        assert_eq!(dene(ag), Trust::Paused(vec!["remote.origin.url".into()]), "{ag}");
    }
    for yerel in ["https://ornek.invalid/depo.git", "file:///C:/depo.git", "file://C:/depo.git", "C:/depo.git", "../depo.git"] {
        assert_eq!(dene(yerel), Trust::Trusted, "{yerel}");
    }
    temizle(&repo);
}

#[test]
fn fsmonitor_duraklatir() {
    let repo = temp_repo("fsmon");
    git(&repo, &["config", "core.fsmonitor", "kotu-program"]);
    let tf = trust_file(&repo);
    match evaluate_with(&yol(&repo), &tf) {
        Trust::Paused(keys) => assert!(keys.iter().any(|k| k == "core.fsmonitor"), "{keys:?}"),
        other => panic!("duraklamaliydi: {other:?}"),
    }
    temizle(&repo);
}

#[test]
fn filtre_duraklatir() {
    let repo = temp_repo("filtre");
    git(&repo, &["config", "filter.lfs.process", "git-lfs filter-process"]);
    let tf = trust_file(&repo);
    match evaluate_with(&yol(&repo), &tf) {
        Trust::Paused(keys) => assert!(keys.iter().any(|k| k == "filter.lfs.process"), "{keys:?}"),
        other => panic!("duraklamaliydi: {other:?}"),
    }
    temizle(&repo);
}

#[test]
fn filtre_adinda_esittir_duraklatir() {
    // `[filter "a=b"]`. `-c` kullanmadigimiz icin `=` bolme sorunu
    // yok; allowlist anahtari yine de yakaliyor.
    let repo = temp_repo("esittir");
    git(&repo, &["config", "filter.a=b.process", "kotu"]);
    let tf = trust_file(&repo);
    match evaluate_with(&yol(&repo), &tf) {
        Trust::Paused(keys) => assert!(keys.iter().any(|k| k.contains("process")), "{keys:?}"),
        other => panic!("duraklamaliydi: {other:?}"),
    }
    temizle(&repo);
}

#[test]
fn include_duraklatir() {
    // `[include] path = ...`. `--no-includes` izlemese de anahtarin
    // KENDISI cikti da gorunup guvenli-listede-degil diye yakalaniyor.
    let repo = temp_repo("include");
    git(&repo, &["config", "include.path", "gizli.cfg"]);
    let tf = trust_file(&repo);
    match evaluate_with(&yol(&repo), &tf) {
        Trust::Paused(keys) => assert!(keys.iter().any(|k| k.starts_with("include")), "{keys:?}"),
        other => panic!("duraklamaliydi: {other:?}"),
    }
    temizle(&repo);
}

#[test]
fn worktree_config_da_denetlenir() {
    // Süzgeç/fsmonitor `config.worktree` içinde olabilir; `--local`
    // onu listelemiyordu. worktreeConfig açıkken o dosyayı da okuyup denetliyoruz.
    let repo = temp_repo("wtcfg");
    git(&repo, &["config", "extensions.worktreeConfig", "true"]);
    let gitdir = repo.join(".git");
    std::fs::write(gitdir.join("config.worktree"), "[core]\n\tfsmonitor = \"kotu\"\n").unwrap();
    let tf = trust_file(&repo);
    match evaluate_with(&yol(&repo), &tf) {
        Trust::Paused(keys) => assert!(keys.iter().any(|k| k == "core.fsmonitor"), "{keys:?}"),
        other => panic!("config.worktree denetlenmeliydi: {other:?}"),
    }
    temizle(&repo);
}

#[test]
fn worktree_config_tamsayi_bayrakla_da_denetlenir() {
    // `worktreeConfig=2` git'te "açık" (sıfır dışı tamsayı); yalnızca true/yes/on/1'e
    // bakmak bunu kaçırırdı. `config.worktree` dosyası varsa her zaman denetleniyor.
    let repo = temp_repo("wtcfg2");
    git(&repo, &["config", "extensions.worktreeConfig", "2"]);
    let gitdir = repo.join(".git");
    std::fs::write(gitdir.join("config.worktree"), "[core]\n\tfsmonitor = \"kotu\"\n").unwrap();
    let tf = trust_file(&repo);
    match evaluate_with(&yol(&repo), &tf) {
        Trust::Paused(keys) => assert!(keys.iter().any(|k| k == "core.fsmonitor"), "{keys:?}"),
        other => panic!("worktreeConfig=2'de de denetlenmeliydi: {other:?}"),
    }
    temizle(&repo);
}

#[test]
fn core_worktree_kendi_agacina_cozulunce_guvenli() {
    // Alt modülde git `core.worktree`yi KENDİSİ yazıyor ve değer `.git`in bulunduğu
    // klasöre çözülüyor; her girişte soru çıkmamalı.
    let repo = temp_repo("wt-benign");
    let tf = trust_file(&repo);
    // Git'in yazdığı iki biçim: `.git`e göre yol ve düz ayraçlı tam yol.
    let tam = crate::agents::display_path(&crate::agents::real_path(&repo)).replace('\\', "/");
    for deger in ["..", &tam] {
        git(&repo, &["config", "core.worktree", deger]);
        assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted, "{deger}");
    }
    temizle(&repo);
}

#[test]
fn core_worktree_baska_yere_cozulunce_duraklatir() {
    // Değer başka bir yeri (örn. ağ) gösteriyorsa saldırı olabilir → duraklat.
    let repo = temp_repo("wt-malign");
    git(&repo, &["config", "core.worktree", "//saldirgan/pay/agac"]);
    let tf = trust_file(&repo);
    match evaluate_with(&yol(&repo), &tf) {
        Trust::Paused(keys) => assert!(keys.iter().any(|k| k == "core.worktree"), "{keys:?}"),
        other => panic!("duraklamaliydi: {other:?}"),
    }
    temizle(&repo);
}

#[test]
fn baska_ag_konumundaki_depo_adresiyle_soruluyor_ve_guvenilebiliyor() {
    for dosya in [".git", ".git/commondir"] {
        let root = tek_klasor("ag-adresi");
        std::fs::create_dir_all(&root).unwrap();
        let adres = "//Sunucu.invalid/pay/depo/.git";
        if dosya == ".git" {
            std::fs::write(root.join(dosya), format!("gitdir: {adres}\n")).unwrap();
        } else {
            git(&root, &["init", "--quiet"]);
            std::fs::write(root.join(dosya), format!("{adres}\n")).unwrap();
        }
        let tf = trust_file(&root);
        assert_eq!(evaluate_with(&yol(&root), &tf), Trust::Paused(vec![format!("gitdir → {adres}")]));
        assert!(readable(&yol(&root)).is_none(), "güvenilmeyen adres okunmamalı");
        // Kimlik adresin yazısı: güvenmek için oraya bağlanmak gerekmiyor.
        guven(&root, &tf);
        assert!(load_trusted(&tf).contains_key("//sunucu.invalid/pay/depo/.git"));
        assert_eq!(evaluate_with(&yol(&root), &tf), Trust::Trusted);
        temizle(&root);
    }
}

/// Deponun `objects/info/alternates` dosyasını yazar.
fn alternates_yaz(objects: &Path, icerik: &str) {
    std::fs::create_dir_all(objects.join("info")).unwrap();
    std::fs::write(objects.join("info/alternates"), icerik).unwrap();
}

#[test]
fn alternates_ag_konumu_duraklatir() {
    // Git nesne ararken bu dosyadaki yollara bakıyor.
    let repo = temp_repo("alt-ag");
    let tf = trust_file(&repo);
    let ara = repo.join("ara/objects");
    let duraklat = Trust::Paused(vec!["objects/info/alternates".into()]);
    for icerik in [
        "//sunucu.invalid/pay/objects\n",
        "# açıklama\n//sunucu.invalid/pay/objects\n",
        // Tırnaklı satırda git kaçış dizilerini çözüyor; yol yazıldığı gibi değil.
        "\"//sunucu.invalid/pay/objects\"\n",
    ] {
        alternates_yaz(&repo.join(".git/objects"), icerik);
        assert_eq!(evaluate_with(&yol(&repo), &tf), duraklat, "{icerik}");
    }
    // Zincir: yerel bir klasörün kendi `alternates`i ağı gösteriyor.
    alternates_yaz(&repo.join(".git/objects"), &format!("{}\n", yol(&ara)));
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted);
    alternates_yaz(&ara, "//sunucu.invalid/pay/objects\n");
    assert_eq!(evaluate_with(&yol(&repo), &tf), duraklat);
    temizle(&repo);
}

#[test]
fn alternates_yerel_konum_guvenli() {
    // Yerel alternates (örn. `clone --reference`) meşru; kendini gösteren dosya da bitmeli.
    let repo = temp_repo("alt-yerel");
    let tf = trust_file(&repo);
    let objects = repo.join(".git/objects");
    alternates_yaz(&objects, "# paylasim\nC:/paylasim/repo/.git/objects\n");
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted);
    alternates_yaz(&objects, &format!("{}\n", yol(&objects)));
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted);
    temizle(&repo);
}

#[test]
fn guven_dosyasi_duraklatmayi_ezer() {
    let repo = temp_repo("guvendim");
    git(&repo, &["config", "core.fsmonitor", "kotu"]);
    let tf = trust_file(&repo);
    // Güvenmeden önce: duraklatılmış.
    assert!(matches!(evaluate_with(&yol(&repo), &tf), Trust::Paused(_)));
    guven(&repo, &tf);
    // Artık güvenli, riskli ayara rağmen.
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted);
    temizle(&repo);
}

#[test]
fn guvenilen_depo_kullanicinin_gordugu_yolla_saklaniyor() {
    let repo = temp_repo("Liste-Adi");
    let alt = repo.join("src");
    std::fs::create_dir_all(&alt).unwrap();
    let tf = trust_file(&repo);
    guven(&alt, &tf);
    guven(&repo, &tf);

    let list: Vec<(String, String)> = load_trusted(&tf).into_iter().collect();
    let kok = crate::agents::display_path(&crate::agents::real_path(&repo));
    assert_eq!(list, [(normalize(&repo.join(".git")), kok)], "alt klasör ayrı kayıt açmamalı");
    assert!(trust_in(&yol(repo.parent().unwrap()), &tf).is_err(), "depo olmayan klasör kaydedilmemeli");
    temizle(&repo);
}

#[test]
fn bozuk_guven_dosyasi_kimseye_guvenmiyor() {
    let repo = temp_repo("bozuk-liste");
    git(&repo, &["config", "core.fsmonitor", "kotu"]);
    let tf = trust_file(&repo);
    std::fs::write(&tf, "{ yarim").unwrap();
    assert!(matches!(evaluate_with(&yol(&repo), &tf), Trust::Paused(_)));
    guven(&repo, &tf);
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted);
    temizle(&repo);
}

#[test]
fn guvenilen_filtreli_depoda_git_kosuyor() {
    // git-crypt / nbstripout gibi KENDİ süzgeci olan depo: önce soruluyor, kullanıcı
    // güvenince git süzgeçle birlikte koşuyor.
    let repo = temp_repo("git-crypt");
    git(&repo, &["config", "filter.git-crypt.clean", "git-crypt clean"]);
    git(&repo, &["config", "filter.git-crypt.smudge", "git-crypt smudge"]);
    let tf = trust_file(&repo);
    assert!(matches!(evaluate_with(&yol(&repo), &tf), Trust::Paused(_)));
    guven(&repo, &tf);
    assert_eq!(evaluate_with(&yol(&repo), &tf), Trust::Trusted);
    temizle(&repo);
}

#[test]
fn yerel_textconv_duraklatir() {
    // Fark metne çevirmeyi (`textconv`) kapatmıyor: kullanıcının GENEL ayarındaki çevirici
    // (Git for Windows Word/PDF'i böyle gösteriyor) çalışsın. Deponun kendi tanımladığı
    // çevirici ise kapıda durmalı.
    let repo = temp_repo("textconv");
    git(&repo, &["config", "diff.gizli.textconv", "cat gizli #"]);
    let tf = trust_file(&repo);
    match evaluate_with(&yol(&repo), &tf) {
        Trust::Paused(keys) => assert!(keys.iter().any(|k| k == "diff.gizli.textconv"), "{keys:?}"),
        other => panic!("duraklamaliydi: {other:?}"),
    }
    temizle(&repo);
}

// --------------------------------------------------------------- yardımcılar

fn tek_klasor(ad: &str) -> std::path::PathBuf {
    std::env::temp_dir().join(format!(
        "nterminal-trust-{ad}-{}-{:?}",
        std::process::id(),
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
    ))
}

fn temp_repo(ad: &str) -> std::path::PathBuf {
    let root = tek_klasor(ad);
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&root).unwrap();
    git(&root, &["init", "--quiet"]);
    git(&root, &["config", "user.email", "test@nterminal"]);
    git(&root, &["config", "user.name", "NTerminal Test"]);
    git(&root, &["config", "core.autocrlf", "false"]);
    root
}

fn git(root: &std::path::Path, args: &[&str]) {
    let out = Command::new("git").current_dir(root).args(args).output().expect("git calistirilamadi");
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
}

/// Depoyu `tf` güven dosyasına yazar.
fn guven(repo: &std::path::Path, tf: &std::path::Path) {
    trust_in(&yol(repo), tf).unwrap();
}

/// Deponun DIŞINDA bir güven dosyası yolu (denetim için boş başlar).
fn trust_file(repo: &std::path::Path) -> std::path::PathBuf {
    repo.parent().unwrap().join(format!(
        "trust-{}.json",
        repo.file_name().unwrap().to_string_lossy()
    ))
}

fn yol(p: &std::path::Path) -> String {
    p.to_string_lossy().to_string()
}

fn temizle(root: &std::path::Path) {
    let _ = std::fs::remove_dir_all(root);
}
