//! Windows hizmetleri ve yonetici izniyle calistirma: normal yetkinin
//! yetmedigi portlari kapatmak icin (bkz. `ports::kill_as_admin`).
//!
//! N-Terminal'in kendisi yukseltilmiyor. Windows'un `sc.exe` ya da
//! `taskkill.exe`si tek bir is icin, kullanici Windows'un izin penceresini
//! onaylarsa calisiyor.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct Service {
    /// Hizmetin anahtari: `postgresql-x64-18`.
    pub name: String,
    /// Kullaniciya gosterilen adi.
    pub display: String,
}

/// Sureci calistiran hizmet: kendisi ya da en yakin atasi (`postgres.exe`nin
/// hizmeti ebeveyni `pg_ctl.exe`).
///
/// Tek surecte birden cok hizmet varsa `None`: hangisinin portu actigi belli
/// degil, digerlerini de durdurmak olmaz.
#[cfg(any(windows, test))]
pub fn service_of(
    pid: u32,
    procs: &[(u32, u32, String)],
    running: &[(u32, Service)],
) -> Option<Service> {
    let mut seen = std::collections::HashSet::new();
    let mut at = pid;
    while seen.insert(at) {
        let mut here = running.iter().filter(|(owner, _)| *owner == at);
        if let Some((_, service)) = here.next() {
            return here.next().is_none().then(|| service.clone());
        }
        at = procs.iter().find(|p| p.0 == at)?.1;
    }
    None
}

#[cfg(windows)]
pub use ffi::{in_user_session, run_as_admin, running};

#[cfg(windows)]
mod ffi {
    use super::Service;
    use std::ffi::c_void;
    use std::io::{Error, ErrorKind, Result};
    use std::ptr::{null, null_mut};

    type Handle = *mut c_void;

    const SC_MANAGER_ENUMERATE_SERVICE: u32 = 0x0004;
    const SERVICE_WIN32: u32 = 0x30;
    const SERVICE_ACTIVE: u32 = 1;
    const ERROR_MORE_DATA: i32 = 234;
    const ERROR_CANCELLED: i32 = 1223;

    /// `ENUM_SERVICE_STATUS_PROCESSW`.
    #[repr(C)]
    struct ServiceRow {
        name: *const u16,
        display: *const u16,
        /// `SERVICE_STATUS_PROCESS`in ilk yedi alani.
        status: [u32; 7],
        pid: u32,
        flags: u32,
    }

    /// `SHELLEXECUTEINFOW`.
    #[repr(C)]
    struct ExecuteInfo {
        size: u32,
        mask: u32,
        owner: Handle,
        verb: *const u16,
        file: *const u16,
        parameters: *const u16,
        directory: *const u16,
        show: i32,
        instance: Handle,
        id_list: *mut c_void,
        class: *const u16,
        class_key: Handle,
        hot_key: u32,
        icon: Handle,
        process: Handle,
    }

    #[link(name = "advapi32")]
    unsafe extern "system" {
        fn OpenSCManagerW(machine: *const u16, database: *const u16, access: u32) -> Handle;
        fn CloseServiceHandle(handle: Handle) -> i32;
        fn EnumServicesStatusExW(
            manager: Handle,
            level: i32,
            kind: u32,
            state: u32,
            rows: *mut c_void,
            size: u32,
            needed: *mut u32,
            count: *mut u32,
            resume: *mut u32,
            group: *const u16,
        ) -> i32;
    }

    #[link(name = "shell32")]
    unsafe extern "system" {
        fn ShellExecuteExW(info: *mut ExecuteInfo) -> i32;
    }

    #[link(name = "ole32")]
    unsafe extern "system" {
        fn CoInitializeEx(reserved: *mut c_void, model: u32) -> i32;
        fn CoUninitialize();
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetSystemDirectoryW(buffer: *mut u16, size: u32) -> u32;
        fn ProcessIdToSessionId(pid: u32, session: *mut u32) -> i32;
        fn WaitForSingleObject(handle: Handle, millis: u32) -> u32;
        fn GetExitCodeProcess(process: Handle, code: *mut u32) -> i32;
        fn CloseHandle(handle: Handle) -> i32;
    }

    /// Calisan hizmetler ve surecleri; yonetici olmak gerekmiyor.
    pub fn running() -> Vec<(u32, Service)> {
        // SAFETY: null adlar bu bilgisayarin varsayilan veritabani demek.
        let manager = unsafe { OpenSCManagerW(null(), null(), SC_MANAGER_ENUMERATE_SERVICE) };
        if manager.is_null() {
            return Vec::new();
        }
        let mut found = Vec::new();
        let mut size = 128 * 1024u32;
        // Boy sorulduktan sonra liste buyuyebiliyor.
        for _ in 0..4 {
            // u64: satirin hizasi (isaretciler).
            let mut buf = vec![0u64; (size as usize).div_ceil(8)];
            let (mut needed, mut count, mut resume) = (0, 0, 0);
            // SAFETY: tampon en az `size` bayt; cagri ondan fazlasini yazmiyor.
            let ok = unsafe {
                EnumServicesStatusExW(
                    manager,
                    0,
                    SERVICE_WIN32,
                    SERVICE_ACTIVE,
                    buf.as_mut_ptr().cast(),
                    size,
                    &mut needed,
                    &mut count,
                    &mut resume,
                    null(),
                )
            };
            if ok != 0 {
                // SAFETY: basarili cagri tamponun basina `count` satir yazdi;
                // metinleri de ayni tamponda, sifirla bitiyor.
                found = unsafe {
                    std::slice::from_raw_parts(buf.as_ptr().cast::<ServiceRow>(), count as usize)
                        .iter()
                        .map(|row| {
                            (row.pid, Service { name: text(row.name), display: text(row.display) })
                        })
                        .collect()
                };
                break;
            }
            if Error::last_os_error().raw_os_error() != Some(ERROR_MORE_DATA) {
                break;
            }
            size += needed + 4096;
        }
        // SAFETY: tutamac bizim, bir kez kapatiliyor.
        unsafe { CloseServiceHandle(manager) };
        found
    }

    /// # Safety
    /// `at` sifirla biten gecerli bir UTF-16 metni gostermeli.
    unsafe fn text(at: *const u16) -> String {
        if at.is_null() {
            return String::new();
        }
        // SAFETY: cagiranin sozu; sifira kadar okunuyor.
        unsafe {
            let len = (0..).take_while(|&i| *at.add(i) != 0).count();
            String::from_utf16_lossy(std::slice::from_raw_parts(at, len))
        }
    }

    /// Hizmetler 0 numarali oturumda; kullanicinin programlari degil.
    pub fn in_user_session(pid: u32) -> bool {
        let mut session = 0;
        // SAFETY: yalnizca `session`a yaziyor.
        unsafe { ProcessIdToSessionId(pid, &mut session) != 0 && session != 0 }
    }

    /// `System32`deki programi yonetici olarak calistirip cikis kodunu bekler.
    /// Kullanici Windows'un iznini vermediyse `None`.
    ///
    /// Yol ortam degiskeninden DEGIL Windows'tan soruluyor: degisken
    /// degistirilmis olsa baska bir program yonetici olurdu.
    pub fn run_as_admin(program: &str, args: &str, owner: isize) -> Result<Option<u32>> {
        run("runas", program, args, owner)
    }

    pub(super) fn run(verb: &str, program: &str, args: &str, owner: isize) -> Result<Option<u32>> {
        let mut dir = [0u16; 260];
        // SAFETY: tampon verilen boyda.
        let len = unsafe { GetSystemDirectoryW(dir.as_mut_ptr(), dir.len() as u32) } as usize;
        if len == 0 || len >= dir.len() {
            return Err(Error::last_os_error());
        }
        let dir = String::from_utf16_lossy(&dir[..len]);
        let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let (verb, file) = (wide(verb), wide(&format!("{dir}\\{program}")));
        let (parameters, directory) = (wide(args), wide(&dir));
        const NO_CLOSE_PROCESS: u32 = 0x40;
        const NO_ASYNC: u32 = 0x100;
        const NO_UI: u32 = 0x400;
        const APARTMENT_THREADED: u32 = 0x2;
        const INFINITE: u32 = u32::MAX;
        let mut info = ExecuteInfo {
            size: size_of::<ExecuteInfo>() as u32,
            mask: NO_CLOSE_PROCESS | NO_ASYNC | NO_UI,
            // Izin penceresi bizimkinin onunde acilsin; yoksa gorev
            // cubugunda yanip sonuyor.
            owner: owner as Handle,
            verb: verb.as_ptr(),
            file: file.as_ptr(),
            parameters: parameters.as_ptr(),
            directory: directory.as_ptr(),
            // Konsolu gorunmesin.
            show: 0,
            instance: null_mut(),
            id_list: null_mut(),
            class: null(),
            class_key: null_mut(),
            hot_key: 0,
            icon: null_mut(),
            process: null_mut(),
        };
        // SAFETY: metinler cagri boyunca yasiyor, boyut yazili. COM yalnizca
        // burada acildiysa kapatiliyor.
        let started = unsafe {
            let com = CoInitializeEx(null_mut(), APARTMENT_THREADED);
            let ok = ShellExecuteExW(&mut info) != 0;
            let result = if ok { Ok(()) } else { Err(Error::last_os_error()) };
            if com >= 0 {
                CoUninitialize();
            }
            result
        };
        match started {
            Err(e) if e.raw_os_error() == Some(ERROR_CANCELLED) => return Ok(None),
            other => other?,
        }
        if info.process.is_null() {
            return Err(Error::from(ErrorKind::NotFound));
        }
        let mut code = 0;
        // SAFETY: tutamac acik ve bizim, bir kez kapatiliyor.
        unsafe {
            WaitForSingleObject(info.process, INFINITE);
            let ok = GetExitCodeProcess(info.process, &mut code) != 0;
            let result = if ok { Ok(Some(code)) } else { Err(Error::last_os_error()) };
            CloseHandle(info.process);
            result
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn service(name: &str) -> Service {
        Service { name: name.into(), display: name.into() }
    }

    #[test]
    fn hizmet_surecin_kendisi_ya_da_atasi() {
        let p = |pid, parent, name: &str| (pid, parent, name.to_string());
        let procs = [
            p(5, 0, "services.exe"),
            p(10, 5, "pg_ctl.exe"),
            p(11, 10, "postgres.exe"),
            p(12, 11, "postgres.exe"),
            p(20, 5, "ortak.exe"),
            p(30, 31, "dongu.exe"),
            p(31, 30, "dongu.exe"),
        ];
        let running = [(10, service("pg")), (20, service("a")), (20, service("b"))];
        let of = |pid| service_of(pid, &procs, &running).map(|s| s.name);
        assert_eq!([of(10), of(11), of(12)], [(); 3].map(|_| Some("pg".to_string())));
        // Ortak surec, hizmetlerin yoneticisi, dongu, olmayan surec.
        assert_eq!([of(20), of(5), of(30), of(99)], [(); 4].map(|_| None));
    }

    #[cfg(windows)]
    #[test]
    fn calisan_hizmetler_okunuyor() {
        let found = running();
        // Olay gunlugu her Windows'ta calisiyor.
        let log = found.iter().find(|(_, s)| s.name.eq_ignore_ascii_case("EventLog")).unwrap();
        assert!(log.0 != 0 && !log.1.display.is_empty());
        assert!(!in_user_session(log.0));
    }

    /// Yonetici izni haric ayni yol: izin penceresini test onaylayamaz.
    #[cfg(windows)]
    #[test]
    fn programin_cikis_kodu_bekleniyor() {
        const SERVICE_DOES_NOT_EXIST: u32 = 1060;
        let code = ffi::run("open", "sc.exe", "stop \"nterminal olmayan hizmet\"", 0);
        assert_eq!(code.unwrap(), Some(SERVICE_DOES_NOT_EXIST));
        assert!(ffi::run("open", "nterminal-olmayan.exe", "", 0).is_err());
    }
}
