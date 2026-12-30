//! Windows'ta kabugun surec agaci (Toolhelp32).
//!
//! Tam ekran cubugu (`KeyBar`) on plandaki programin adini gosteriyor. Unix'te
//! bunu terminalin on plan grubu veriyor (tcgetpgrp); ConPTY'de o kavram yok.
//! Yerine kabugun torunlarinin EN DERINDEKI aliniyor: `git pull` -> git.exe ->
//! sh.exe -> vim.exe zincirinde vim.
//!
//! Dosya standart kitaplik ve `procs::Proc` disinda bir seye dayanmiyor: mac'te
//! Windows hedefine gore tek basina denetlenebilsin (`rustc --target
//! x86_64-pc-windows-msvc`). Uygulamanin tamami orada derlenemiyor - Tauri'nin
//! kaynak derleyicisi (`llvm-rc`) gerekiyor.

#[cfg(windows)]
use crate::procs::Proc;

/// Kabugun en derin torununun adi (`vim.exe`). Torun yoksa (istem) None.
#[cfg(windows)]
pub fn deepest_descendant(shell: u32) -> Option<String> {
    deepest(&ffi::snapshot()?, shell)
}

/// Kabugun butun torunlari, ustten alta (bkz. `PtyManager::foreground_procs`).
#[cfg(windows)]
pub fn descendants_of(shell: u32) -> Vec<Proc> {
    let procs = ffi::snapshot().unwrap_or_default();
    levels(&procs, shell).into_iter().flatten().map(proc).collect()
}

/// Sistemdeki butun surecler.
#[cfg(windows)]
pub fn all() -> Vec<Proc> {
    snapshot().iter().map(proc).collect()
}

/// Sistemdeki butun surecler: (pid, ebeveyn pid, exe adi).
#[cfg(windows)]
pub fn snapshot() -> Vec<(u32, u32, String)> {
    ffi::snapshot().unwrap_or_default()
}

/// Surecin calisan dosyasi ve komut satiri; baska bir kullanicinin ya da
/// korunan bir surecinki okunamayabiliyor.
///
/// Surecin BELLEGI okunmuyor: ikisini de cekirdek veriyor ve sinirli bilgi
/// izni yetiyor.
#[cfg(windows)]
pub fn details(pid: u32) -> (Option<std::path::PathBuf>, Vec<String>) {
    let Some(process) = ffi::Process::open(pid) else {
        return (None, Vec::new());
    };
    let args = process.command_line().map(|line| split_args(&line)).unwrap_or_default();
    (process.image().map(Into::into), args)
}

/// Sureci kapatir; baska bir kullanicininki "erisim engellendi" veriyor.
#[cfg(windows)]
pub fn terminate(pid: u32) -> std::io::Result<()> {
    ffi::terminate(pid)
}

/// Tutamac yasadikca pid baska bir surece verilmiyor.
#[cfg(windows)]
pub fn hold(pid: u32) -> Option<impl Drop> {
    ffi::Process::open(pid)
}

/// Komut satirinin parcalari, programin kendisinin gordugu gibi
/// (`CommandLineToArgvW`): tirnagin ici bolunmuyor, `\"` tirnagin kendisi.
#[cfg(any(windows, test))]
fn split_args(line: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut arg: Option<String> = None;
    let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if matches!(c, ' ' | '\t') && !quoted {
            args.extend(arg.take());
            continue;
        }
        let text = arg.get_or_insert_with(String::new);
        match c {
            '"' if quoted && chars.next_if_eq(&'"').is_some() => text.push('"'),
            '"' => quoted = !quoted,
            '\\' => {
                let mut count = 1;
                while chars.next_if_eq(&'\\').is_some() {
                    count += 1;
                }
                // Ters bolu yalnizca tirnagin onunde kacis: ciftler teke iner.
                let escapes = chars.peek() == Some(&'"');
                text.push_str(&"\\".repeat(if escapes { count / 2 } else { count }));
                if escapes && count % 2 == 1 {
                    text.extend(chars.next());
                }
            }
            _ => text.push(c),
        }
    }
    args.extend(arg);
    args
}

/// Toolhelp32 baslangic zamanini vermiyor.
#[cfg(windows)]
fn proc((pid, _, name): &(u32, u32, String)) -> Proc {
    Proc { pid: *pid, name: name.clone(), started_at: None, order: 0 }
}

/// Konsolun kendi surecleri: ConPTY'nin ana makinesi kabugun cocugu
/// olabiliyor ama ekrani yoneten program degil.
const CONSOLE_HOSTS: [&str; 2] = ["conhost.exe", "openconsole.exe"];

/// Saf kisim: `(pid, ebeveyn, ad)` listesinde kokun en derin torunu.
///
/// Ayni derinlikte birden cok surec varsa buyuk pid; sonuc kararli olmali.
pub(crate) fn deepest(procs: &[(u32, u32, String)], root: u32) -> Option<String> {
    let last = levels(procs, root).pop()?;
    last.into_iter().max_by_key(|(pid, _, _)| *pid).map(|(_, _, name)| name.clone())
}

/// Kokun torunlari, derinlik derinlik.
///
/// Pid'ler yeniden kullanildigi icin ebeveyn zinciri dongu kurabiliyor (olmus
/// bir ebeveynin pid'i baska bir surece verilmis); gezilen pid bir daha
/// gezilmiyor. Konsol ana makinesi ve altindakiler atlaniyor.
pub(crate) fn levels(procs: &[(u32, u32, String)], root: u32) -> Vec<Vec<&(u32, u32, String)>> {
    let mut seen = std::collections::HashSet::from([root]);
    let mut level = vec![root];
    let mut out = Vec::new();
    loop {
        let next: Vec<&(u32, u32, String)> = procs
            .iter()
            .filter(|(pid, parent, name)| {
                level.contains(parent)
                    && !CONSOLE_HOSTS.iter().any(|host| name.eq_ignore_ascii_case(host))
                    && seen.insert(*pid)
            })
            .collect();
        if next.is_empty() {
            return out;
        }
        level = next.iter().map(|(pid, _, _)| *pid).collect();
        out.push(next);
    }
}

#[cfg(windows)]
mod ffi {
    use std::ffi::c_void;

    type Handle = *mut c_void;

    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const MAX_PATH: usize = 260;

    /// `PROCESSENTRY32W`.
    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; MAX_PATH],
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CreateToolhelp32Snapshot(flags: u32, process_id: u32) -> Handle;
        fn Process32FirstW(snapshot: Handle, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snapshot: Handle, entry: *mut ProcessEntry32W) -> i32;
        fn CloseHandle(handle: Handle) -> i32;
        fn TerminateProcess(process: Handle, exit_code: u32) -> i32;
        fn OpenProcess(access: u32, inherit: i32, process_id: u32) -> Handle;
        fn QueryFullProcessImageNameW(
            process: Handle,
            flags: u32,
            name: *mut u16,
            size: *mut u32,
        ) -> i32;
    }

    #[link(name = "ntdll")]
    unsafe extern "system" {
        fn NtQueryInformationProcess(
            process: Handle,
            class: u32,
            info: *mut c_void,
            len: u32,
            needed: *mut u32,
        ) -> i32;
    }

    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    /// `ProcessCommandLineInformation` (Windows 8.1+).
    const COMMAND_LINE: u32 = 60;

    /// `UNICODE_STRING`; uzunluklar bayt.
    #[repr(C)]
    struct UnicodeString {
        length: u16,
        maximum: u16,
        buffer: *const u16,
    }

    const PROCESS_TERMINATE: u32 = 0x0001;

    pub fn terminate(pid: u32) -> std::io::Result<()> {
        // SAFETY: yalnizca deger geciyor; tutamac asagida `Process` ile kapaniyor.
        let handle = unsafe { OpenProcess(PROCESS_TERMINATE, 0, pid) };
        if handle.is_null() {
            return Err(std::io::Error::last_os_error());
        }
        let process = Process(handle);
        // SAFETY: tutamac acik ve kapatma izni var.
        match unsafe { TerminateProcess(process.0, 1) } {
            0 => Err(std::io::Error::last_os_error()),
            _ => Ok(()),
        }
    }

    pub struct Process(Handle);

    impl Drop for Process {
        fn drop(&mut self) {
            // SAFETY: tutamac bizim, bir kez kapatiliyor.
            unsafe { CloseHandle(self.0) };
        }
    }

    impl Process {
        pub fn open(pid: u32) -> Option<Self> {
            // SAFETY: yalnizca deger geciyor.
            let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
            (!handle.is_null()).then_some(Self(handle))
        }

        pub fn image(&self) -> Option<String> {
            let mut name = vec![0u16; 1024];
            let mut size = name.len() as u32;
            // SAFETY: tampon `size` karakter; yazilan uzunluk `size`a donuyor.
            let ok = unsafe {
                QueryFullProcessImageNameW(self.0, 0, name.as_mut_ptr(), &mut size)
            };
            (ok != 0).then(|| String::from_utf16_lossy(&name[..size as usize]))
        }

        pub fn command_line(&self) -> Option<String> {
            let mut size = 0u32;
            // SAFETY: bos tampon; cagri yalnizca gereken boyu yaziyor.
            unsafe {
                NtQueryInformationProcess(self.0, COMMAND_LINE, std::ptr::null_mut(), 0, &mut size)
            };
            if (size as usize) < size_of::<UnicodeString>() {
                return None;
            }
            // u64: yapinin hizasi.
            let mut buf = vec![0u64; (size as usize).div_ceil(8)];
            // SAFETY: tampon en az `size` bayt.
            let status = unsafe {
                NtQueryInformationProcess(
                    self.0,
                    COMMAND_LINE,
                    buf.as_mut_ptr().cast(),
                    size,
                    &mut size,
                )
            };
            if status != 0 {
                return None;
            }
            // SAFETY: basarili cagri tamponun basina yapiyi yazdi; boy yukarida.
            let text = unsafe { buf.as_ptr().cast::<UnicodeString>().read() };
            let bytes = usize::from(text.length);
            let at = (text.buffer as usize).checked_sub(buf.as_ptr() as usize)?;
            if at % 2 != 0 || at + bytes > buf.len() * 8 {
                return None;
            }
            // SAFETY: metin ayni tamponun icinde; aralik ve hiza az once denetlendi.
            let text = unsafe { std::slice::from_raw_parts(text.buffer, bytes / 2) };
            Some(String::from_utf16_lossy(text))
        }
    }

    /// Sistemdeki surecler: (pid, ebeveyn pid, exe adi).
    pub fn snapshot() -> Option<Vec<(u32, u32, String)>> {
        // SAFETY: bayrak gecerli; pid 0 "butun surecler" demek.
        let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        // Hata degeri INVALID_HANDLE_VALUE (-1).
        if snap.is_null() || snap as isize == -1 {
            return None;
        }
        let mut out = Vec::new();
        // SAFETY: duz veri yapisi; sifirlanmis hali gecerli, boyut asagida.
        let mut entry: ProcessEntry32W = unsafe { std::mem::zeroed() };
        entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
        // SAFETY: anlik goruntu acik, yapinin boyutu yazili.
        let mut more = unsafe { Process32FirstW(snap, &mut entry) } != 0;
        while more {
            let len = entry.sz_exe_file.iter().position(|&c| c == 0).unwrap_or(MAX_PATH);
            out.push((
                entry.th32_process_id,
                entry.th32_parent_process_id,
                String::from_utf16_lossy(&entry.sz_exe_file[..len]),
            ));
            // SAFETY: yukaridaki gibi.
            more = unsafe { Process32NextW(snap, &mut entry) } != 0;
        }
        // SAFETY: tutamac bizim, bir kez kapatiliyor.
        unsafe { CloseHandle(snap) };
        Some(out)
    }
}

#[cfg(test)]
#[path = "winproc_tests.rs"]
mod tests;
