//! Isletim sisteminin surec bilgisi: bir terminalin on plandaki isi, bir
//! surecin adi, baslangici ve komut satiri.
//!
//! Iki kullanan var: tam ekran cubugu on plandaki programin ADINI gosteriyor
//! (`pty::foreground_program`), "Sessions" bolumu o programin hangi AI araci
//! oldugunu ve hangi oturumu actigini buluyor (`agents::running`).
//!
//! Yalnizca KENDI kullanicimizin surecleri okunabiliyor; okunamayan surec
//! listeye girmiyor. Surec her an olebilir: hicbir okuma hata sayilmiyor.

/// Calisan bir surec.
#[derive(Debug, Clone, PartialEq)]
pub struct Proc {
    pub pid: u32,
    /// Cekirdegin bildirdigi ad, yolsuz ("vim", "node").
    pub name: String,
    /// Baslangic, epoch ms. Windows'ta bilinmiyor.
    pub started_at: Option<i64>,
    /// Baslangic, isletim sisteminin kendi biriminde (macOS mikrosaniye, Linux
    /// saat tiki): siralama icin, ms'ye yuvarlanmadan.
    pub order: u64,
}

/// Bir surec grubunun uyeleri, eskiden yeniye.
#[cfg(unix)]
pub fn in_group(group: u32) -> Vec<Proc> {
    let mut found = platform::in_group(group);
    found.sort_by_key(|p| (p.order, p.pid));
    found
}

/// Verilen sureclerden calisanlar.
#[cfg(unix)]
pub fn lookup(pids: &[u32]) -> Vec<Proc> {
    pids.iter().filter_map(|pid| platform::info(*pid)).collect()
}

#[cfg(windows)]
pub fn lookup(pids: &[u32]) -> Vec<Proc> {
    let mut found = crate::winproc::all();
    found.retain(|p| pids.contains(&p.pid));
    found
}

/// Surecin komut satiri. Windows'ta okunmuyor (baska bir surecin bellegi):
/// bos.
#[cfg(unix)]
pub fn args(pid: u32) -> Vec<String> {
    platform::args(pid).unwrap_or_default()
}

#[cfg(windows)]
pub fn args(_pid: u32) -> Vec<String> {
    Vec::new()
}

/// Surecin KULLANICININ bildigi adi.
///
/// macOS sembolik bagi cozup calisan DOSYANIN adini veriyor. Claude Code'un
/// dosyasi surumuyle adlandirilmis (`~/.local/bin/claude` ->
/// `.../claude/versions/2.1.291`): tus cubugunda "claude" yerine "2.1.291"
/// yaziyordu. Surum numarasi bir program adi degil; o zaman yazilan ad.
#[cfg(unix)]
pub fn shown_name(proc: &Proc) -> String {
    if !is_version(&proc.name) {
        return proc.name.clone();
    }
    typed_name(&args(proc.pid)).unwrap_or_else(|| proc.name.clone())
}

/// Komut satirindaki program, yolsuz; o da bir surumse `None`.
#[cfg(any(unix, test))]
fn typed_name(args: &[String]) -> Option<String> {
    let name = args.first()?.rsplit('/').next()?;
    (!name.is_empty() && !is_version(name)).then(|| name.to_string())
}

/// "2.1.291", "2.1.291-beta.1"; "7z" ve "2to3-3.9" degil.
#[cfg(any(unix, test))]
fn is_version(name: &str) -> bool {
    let number = name.split(['-', '+']).next().unwrap_or(name);
    number.contains('.') && number.chars().all(|c| c.is_ascii_digit() || c == '.')
}

/// Surecin calisma klasoru. Windows'ta okunmuyor: `None`.
#[cfg(unix)]
pub fn cwd(pid: u32) -> Option<std::path::PathBuf> {
    platform::cwd(pid)
}

#[cfg(windows)]
pub fn cwd(_pid: u32) -> Option<std::path::PathBuf> {
    None
}

#[cfg(target_os = "macos")]
mod platform {
    use super::Proc;
    use std::mem::{size_of, MaybeUninit};
    use std::os::unix::ffi::OsStringExt;
    use std::path::PathBuf;

    pub fn cwd(pid: u32) -> Option<PathBuf> {
        let mut info = MaybeUninit::<libc::proc_vnodepathinfo>::zeroed();
        let want = size_of::<libc::proc_vnodepathinfo>() as libc::c_int;
        // SAFETY: yapi `want` bayt; cekirdek en fazla o kadar yaziyor.
        let got = unsafe {
            libc::proc_pidinfo(
                libc::c_int::try_from(pid).ok()?,
                libc::PROC_PIDVNODEPATHINFO,
                0,
                info.as_mut_ptr().cast(),
                want,
            )
        };
        if got != want {
            return None;
        }
        // SAFETY: `proc_pidinfo` yapinin tamamini doldurdu.
        let info = unsafe { info.assume_init() };
        // libc yolu 32x32'lik bir dizi olarak tanimliyor; bellekte duz 1024 bayt.
        let bytes: Vec<u8> = info
            .pvi_cdir
            .vip_path
            .iter()
            .flatten()
            .take_while(|&&c| c != 0)
            .map(|&c| c as u8)
            .collect();
        (!bytes.is_empty()).then(|| PathBuf::from(std::ffi::OsString::from_vec(bytes)))
    }

    pub fn in_group(group: u32) -> Vec<Proc> {
        let mut pids = vec![0 as libc::pid_t; 256];
        let bytes = (pids.len() * size_of::<libc::pid_t>()) as libc::c_int;
        // SAFETY: tampon `bytes` bayt; cekirdek en fazla o kadar yaziyor. Donen
        // deger pid SAYISI (olculdu: iki surecli grupta 2).
        let count = unsafe {
            libc::proc_listpgrppids(group as libc::pid_t, pids.as_mut_ptr().cast(), bytes)
        };
        let count = usize::try_from(count).unwrap_or(0).min(pids.len());
        pids.iter()
            .take(count)
            .filter_map(|&pid| u32::try_from(pid).ok())
            .filter(|&pid| pid > 0)
            .filter_map(info)
            .collect()
    }

    pub fn info(pid: u32) -> Option<Proc> {
        let mut info = MaybeUninit::<libc::proc_bsdinfo>::zeroed();
        let want = size_of::<libc::proc_bsdinfo>() as libc::c_int;
        // SAFETY: yapi `want` bayt; cekirdek en fazla o kadar yaziyor.
        let got = unsafe {
            libc::proc_pidinfo(
                libc::c_int::try_from(pid).ok()?,
                libc::PROC_PIDTBSDINFO,
                0,
                info.as_mut_ptr().cast(),
                want,
            )
        };
        if got != want {
            return None;
        }
        // SAFETY: `proc_pidinfo` yapinin tamamini doldurdu.
        let info = unsafe { info.assume_init() };
        let name = c_name(&info.pbi_name).or_else(|| c_name(&info.pbi_comm))?;
        let order = info
            .pbi_start_tvsec
            .saturating_mul(1_000_000)
            .saturating_add(info.pbi_start_tvusec);
        Some(Proc { pid, name, started_at: i64::try_from(order / 1000).ok(), order })
    }

    fn c_name(raw: &[libc::c_char]) -> Option<String> {
        let bytes: Vec<u8> = raw.iter().take_while(|&&c| c != 0).map(|&c| c as u8).collect();
        (!bytes.is_empty()).then(|| String::from_utf8_lossy(&bytes).into_owned())
    }

    /// `KERN_PROCARGS2`: arguman sayisi, calistirilan dosya, argumanlar - ve
    /// arkasinda ORTAM degiskenleri. Ortamda parola ve anahtar olabilir:
    /// yalnizca arguman sayisi kadar dize okunuyor, tampon hemen birakiliyor.
    pub fn args(pid: u32) -> Option<Vec<String>> {
        // Cekirdek kucuk tampona SONDAN dolduruyor (argumanlar degil ortam
        // gelirdi); o yuzden azami boy.
        let mut max: libc::c_int = 0;
        let mut size = size_of::<libc::c_int>();
        let mut mib = [libc::CTL_KERN, libc::KERN_ARGMAX];
        // SAFETY: cikti bir `c_int`, boyutu `size`.
        let ok = unsafe {
            libc::sysctl(
                mib.as_mut_ptr(),
                2,
                (&raw mut max).cast(),
                &mut size,
                std::ptr::null_mut(),
                0,
            )
        };
        let max = usize::try_from(max).ok().filter(|m| ok == 0 && *m > 0)?;
        let mut buf = vec![0u8; max];
        let mut size = buf.len();
        let mut mib = [libc::CTL_KERN, libc::KERN_PROCARGS2, libc::c_int::try_from(pid).ok()?];
        // SAFETY: tampon `size` bayt; cekirdek yazdigi boyu `size`a koyuyor.
        let ok = unsafe {
            libc::sysctl(
                mib.as_mut_ptr(),
                3,
                buf.as_mut_ptr().cast(),
                &mut size,
                std::ptr::null_mut(),
                0,
            )
        };
        if ok != 0 {
            return None;
        }
        super::parse_procargs(buf.get(..size)?)
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::{parse_stat, Proc};
    use std::sync::OnceLock;

    pub fn cwd(pid: u32) -> Option<std::path::PathBuf> {
        std::fs::read_link(format!("/proc/{pid}/cwd")).ok()
    }

    pub fn in_group(group: u32) -> Vec<Proc> {
        let Ok(dir) = std::fs::read_dir("/proc") else {
            return Vec::new();
        };
        dir.flatten()
            .filter_map(|e| e.file_name().to_str()?.parse::<u32>().ok())
            .filter_map(read)
            .filter(|(_, of)| *of == group)
            .map(|(proc, _)| proc)
            .collect()
    }

    pub fn info(pid: u32) -> Option<Proc> {
        read(pid).map(|(proc, _)| proc)
    }

    fn read(pid: u32) -> Option<(Proc, u32)> {
        let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        let (name, group, order) = parse_stat(&stat)?;
        Some((Proc { pid, name, started_at: epoch_ms(order), order }, group))
    }

    /// Acilistan beri tik -> epoch ms.
    fn epoch_ms(ticks: u64) -> Option<i64> {
        static BOOT: OnceLock<Option<i64>> = OnceLock::new();
        let boot = (*BOOT.get_or_init(|| {
            std::fs::read_to_string("/proc/stat")
                .ok()?
                .lines()
                .find_map(|l| l.strip_prefix("btime "))?
                .trim()
                .parse()
                .ok()
        }))?;
        // SAFETY: `sysconf` bellege dokunmuyor.
        let hz = u64::try_from(unsafe { libc::sysconf(libc::_SC_CLK_TCK) }).ok().filter(|h| *h > 0)?;
        Some(boot * 1000 + i64::try_from(ticks.saturating_mul(1000) / hz).ok()?)
    }

    pub fn args(pid: u32) -> Option<Vec<String>> {
        let raw = std::fs::read(format!("/proc/{pid}/cmdline")).ok()?;
        Some(
            raw.split(|b| *b == 0)
                .filter(|a| !a.is_empty())
                .map(|a| String::from_utf8_lossy(a).into_owned())
                .collect(),
        )
    }
}

#[cfg(all(unix, not(any(target_os = "macos", target_os = "linux"))))]
mod platform {
    use super::Proc;

    pub fn cwd(_pid: u32) -> Option<std::path::PathBuf> {
        None
    }

    pub fn in_group(_group: u32) -> Vec<Proc> {
        Vec::new()
    }

    pub fn info(_pid: u32) -> Option<Proc> {
        None
    }

    pub fn args(_pid: u32) -> Option<Vec<String>> {
        None
    }
}

/// `/proc/<pid>/stat`: (ad, grup, baslangic). Ad parantez icinde ve bosluk
/// ya da parantez icerebiliyor; alanlar SON `)`ten sonra basliyor. Oradan
/// sonraki ucuncu alan grup (`pgrp`), yirminci baslangic zamani.
#[cfg(any(target_os = "linux", test))]
fn parse_stat(stat: &str) -> Option<(String, u32, u64)> {
    let open = stat.find('(')?;
    let close = stat.rfind(')')?;
    let name = stat.get(open + 1..close)?.to_string();
    let fields: Vec<&str> = stat.get(close + 1..)?.split_whitespace().collect();
    let pgrp = fields.get(2)?.parse().ok()?;
    let start = fields.get(19)?.parse().ok()?;
    Some((name, pgrp, start))
}

/// `KERN_PROCARGS2` tamponu: `argc` (i32), calistirilan dosyanin yolu, dolgu
/// sifirlari, `argc` adet arguman. Sonrasi (ortam) okunmuyor.
#[cfg(any(target_os = "macos", test))]
fn parse_procargs(buf: &[u8]) -> Option<Vec<String>> {
    let (count, rest) = buf.split_first_chunk::<4>()?;
    let count = usize::try_from(i32::from_ne_bytes(*count)).ok()?;
    let path_end = rest.iter().position(|b| *b == 0)?;
    let rest = rest.get(path_end..)?;
    let start = rest.iter().position(|b| *b != 0)?;
    Some(
        rest.get(start..)?
            .split(|b| *b == 0)
            .take(count)
            .map(|a| String::from_utf8_lossy(a).into_owned())
            .collect(),
    )
}

#[cfg(test)]
#[path = "procs_tests.rs"]
mod tests;
