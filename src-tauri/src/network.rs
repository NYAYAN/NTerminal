//! Bu bilgisayarin yerel agdaki yeri: baskalarina verilecek adres, agin turu ve
//! Windows Guvenlik Duvari. Agdan erisim (`lan.rs`) kullaniyor.

use std::net::{IpAddr, Ipv4Addr};

/// Bagli olunan ag.
#[derive(Debug, Clone, PartialEq)]
pub struct Network {
    /// Baskalarina verilecek adres.
    pub address: Ipv4Addr,
    /// Adresin ag kisminin uzunlugu (bit).
    pub prefix: u8,
    /// Baska bir ag ayni adresi verebiliyor; gecis bundan anlasiliyor.
    pub id: String,
    pub name: String,
    /// Herkese acik (kafe, otel). `None`: isletim sistemi soylemiyor.
    pub public: Option<bool>,
}

impl Network {
    /// Baglanan bu agdan ya da arkasindaki ozel aglardan mi.
    pub fn admits(&self, peer: IpAddr) -> bool {
        let IpAddr::V4(peer) = peer.to_canonical() else { return false };
        let mask = u32::MAX.checked_shl(32 - u32::from(self.prefix.min(32))).unwrap_or(u32::MAX);
        let same = (u32::from(peer) ^ u32::from(self.address)) & mask == 0;
        same || peer.is_private() || peer.is_link_local() || peer.is_loopback()
    }
}

/// Bagli bir ag karti.
#[derive(Debug, Clone)]
struct Adapter {
    address: Ipv4Addr,
    prefix: u8,
    /// Varsayilan ag gecidi var.
    gateway: bool,
    /// Gercek kart (kablo, Wi-Fi); VPN'in ya da sanal makinenin degil.
    hardware: bool,
    metric: u32,
    id: String,
}

/// Adresi baskalarina verilecek kart.
///
/// Kartin TURUNE bakmak yetmiyor: VPN ve sanal makine kartlari da "Ethernet"
/// (goruldu: Fortinet). Gecidi olan sanal kart, gecidi olan gercek kart yoksa:
/// Hyper-V'nin dis anahtari gercek kartin adresini ustune aliyor. WSL'in ve
/// Hyper-V'nin ic anahtarinin gecidi yok.
fn choose(adapters: Vec<Adapter>) -> Option<Adapter> {
    adapters
        .into_iter()
        .filter(|a| a.gateway || a.hardware)
        .filter(|a| !(a.address.is_loopback() || a.address.is_link_local() || a.address.is_unspecified()))
        .min_by_key(|a| (!a.gateway, !a.hardware, a.metric))
}

/// Agdan gelen baglanti bu programa ulasiyor mu.
#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(not(windows), allow(dead_code))]
pub enum Firewall {
    Open,
    /// `allow` ile izin eklenebiliyor.
    Blocked,
    /// Kurulusun ilkesi ya da "gelen butun baglantilari engelle": buradan
    /// eklenen izin ise yaramaz.
    Locked,
}

pub use platform::{address, current, firewall};

/// Guvenlik duvarina izin ekler; kullanici Windows'un iznini vermediyse `false`.
/// `owner`: izin penceresinin ait oldugu pencere.
///
/// Uygulama kapaninca izin kaliyor: N-Terminal bir sey dinlemiyor, silmek de her
/// seferinde yonetici izni isterdi.
#[cfg(windows)]
pub fn allow(owner: isize) -> Result<bool, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    match crate::winservice::run_as_admin("netsh.exe", &rule(&exe), owner) {
        Ok(Some(0)) => Ok(true),
        Ok(None) => Ok(false),
        Ok(Some(code)) => Err(format!("guvenlik duvari izni eklenemedi (netsh.exe: {code})")),
        Err(e) => Err(e.to_string()),
    }
}

/// `profile=any` bilerek: herkese acik agda "Yine de ac" diyene de acilsin.
/// Uzak taraf yalnizca ayni ag.
#[cfg(any(windows, test))]
fn rule(exe: &std::path::Path) -> String {
    format!(
        "advfirewall firewall add rule name=\"N-Terminal\" dir=in action=allow \
         program=\"{}\" protocol=TCP remoteip=localsubnet profile=any",
        exe.display()
    )
}

#[cfg(windows)]
mod platform {
    use super::{choose, Adapter, Firewall, Network};
    use std::net::Ipv4Addr;
    use windows::core::{BSTR, GUID};
    use windows::Win32::Foundation::{ERROR_BUFFER_OVERFLOW, ERROR_SUCCESS, WIN32_ERROR};
    use windows::Win32::NetworkManagement::IpHelper::{
        GetAdaptersAddresses, GetIfEntry2, GAA_FLAG_INCLUDE_GATEWAYS, GAA_FLAG_SKIP_ANYCAST,
        GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST, IP_ADAPTER_ADDRESSES_LH, MIB_IF_ROW2,
    };
    use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
    use windows::Win32::NetworkManagement::WindowsFirewall::{
        INetFwMgr, INetFwPolicy2, NetFwMgr, NetFwPolicy2, NET_FW_IP_PROTOCOL_TCP,
        NET_FW_IP_VERSION_V4, NET_FW_MODIFY_STATE_OK,
    };
    use windows::Win32::Networking::NetworkListManager::{
        INetworkListManager, NetworkListManager, NLM_NETWORK_CATEGORY_PUBLIC,
    };
    use windows::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::System::Variant::VARIANT;

    /// Kablo ve Wi-Fi (sanal olanlari da). Tunel, PPP ve mobil veri degil.
    const CARDS: [u32; 2] = [6, 71];

    /// COM bu is parcaciginda acik; yalnizca burada acildiysa kapaniyor.
    struct Com(bool);

    impl Com {
        fn open() -> Self {
            // SAFETY: basarili her cagrinin `drop`ta bir kapatmasi var.
            Self(unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok())
        }
    }

    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                // SAFETY: `open` bu is parcaciginda acti; nesneler ondan sonra
                // yaratildigi icin once birakildi.
                unsafe { CoUninitialize() };
            }
        }
    }

    /// Yalnizca adres: agin adini ve turunu sormak bundan cok daha yavas.
    pub fn address() -> Option<Ipv4Addr> {
        Some(chosen()?.0.address)
    }

    fn chosen() -> Option<(Adapter, GUID)> {
        let found = adapters();
        let best = choose(found.iter().map(|(adapter, _)| adapter.clone()).collect())?;
        found.into_iter().find(|(adapter, _)| adapter.id == best.id)
    }

    pub fn current() -> Option<Network> {
        let (Adapter { address, prefix, .. }, card) = chosen()?;
        let (id, name, public) = match network_of(card) {
            Some((id, name, public)) => (id, name, Some(public)),
            None => (format!("{card:?}"), String::new(), None),
        };
        Some(Network { address, prefix, id, name, public })
    }

    /// Bagli kartlar ve kimlikleri.
    fn adapters() -> Vec<(Adapter, GUID)> {
        let flags = GAA_FLAG_INCLUDE_GATEWAYS
            | GAA_FLAG_SKIP_ANYCAST
            | GAA_FLAG_SKIP_MULTICAST
            | GAA_FLAG_SKIP_DNS_SERVER;
        let mut size = 16 * 1024u32;
        // Boy sorulduktan sonra liste buyuyebiliyor.
        for _ in 0..4 {
            // u64: yapinin hizasi.
            let mut buf = vec![0u64; (size as usize).div_ceil(8)];
            let first = buf.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
            // SAFETY: tampon en az `size` bayt; yetmezse gereken boy `size`a yaziliyor.
            let status = unsafe {
                GetAdaptersAddresses(AF_INET.0.into(), flags, None, Some(first), &mut size)
            };
            match WIN32_ERROR(status) {
                // SAFETY: basarili cagri listeyi `buf`un icine kurdu.
                ERROR_SUCCESS => return unsafe { read(first) },
                ERROR_BUFFER_OVERFLOW => {}
                _ => break,
            }
        }
        Vec::new()
    }

    /// # Safety
    /// `first`, `GetAdaptersAddresses`in kurdugu ve hala yasayan listenin basi.
    unsafe fn read(first: *const IP_ADAPTER_ADDRESSES_LH) -> Vec<(Adapter, GUID)> {
        let mut found = Vec::new();
        let mut at = first;
        // SAFETY: cagiranin sozu; liste null ile bitiyor.
        while let Some(card) = unsafe { at.as_ref() } {
            at = card.Next;
            if card.OperStatus != IfOperStatusUp || !CARDS.contains(&card.IfType) {
                continue;
            }
            let mut row = MIB_IF_ROW2 { InterfaceLuid: card.Luid, ..Default::default() };
            // SAFETY: kartin kimligi yazili; cagri kalan alanlari dolduruyor.
            let known = unsafe { GetIfEntry2(&mut row) } == ERROR_SUCCESS;
            /// `InterfaceAndOperStatusFlags`in ilk biti: `HardwareInterface`.
            const HARDWARE: u8 = 1;
            let mut unicast = card.FirstUnicastAddress;
            // SAFETY: ayni tamponun icindeki liste.
            while let Some(entry) = unsafe { unicast.as_ref() } {
                unicast = entry.Next;
                // SAFETY: AF_INET soruldu: adresler `SOCKADDR_IN`.
                let Some(socket) = (unsafe { entry.Address.lpSockaddr.cast::<SOCKADDR_IN>().as_ref() })
                else {
                    continue;
                };
                // SAFETY: birlesimin her hali ayni dort bayt.
                let address = Ipv4Addr::from(unsafe { socket.sin_addr.S_un.S_addr }.to_ne_bytes());
                let adapter = Adapter {
                    address,
                    prefix: entry.OnLinkPrefixLength,
                    gateway: !card.FirstGatewayAddress.is_null(),
                    hardware: known && row.InterfaceAndOperStatusFlags._bitfield & HARDWARE != 0,
                    metric: card.Ipv4Metric,
                    id: format!("{:?} {address}", row.InterfaceGuid),
                };
                found.push((adapter, row.InterfaceGuid));
            }
        }
        found
    }

    /// Kartin bagli oldugu agin kimligi, adi ve herkese acik olup olmadigi.
    fn network_of(card: GUID) -> Option<(String, String, bool)> {
        let _com = Com::open();
        // SAFETY: COM acik; cagrilar yalnizca kendi nesnelerine dokunuyor.
        unsafe {
            let manager: INetworkListManager =
                CoCreateInstance(&NetworkListManager, None, CLSCTX_ALL).ok()?;
            let connections = manager.GetNetworkConnections().ok()?;
            loop {
                let mut next = [None];
                connections.Next(&mut next, None).ok()?;
                let connection = next[0].take()?;
                if connection.GetAdapterId().is_ok_and(|id| id == card) {
                    let network = connection.GetNetwork().ok()?;
                    let id = network.GetNetworkId().ok()?;
                    let name = network.GetName().ok()?;
                    let public = network.GetCategory().ok()? == NLM_NETWORK_CATEGORY_PUBLIC;
                    return Some((format!("{id:?}"), name.to_string(), public));
                }
            }
        }
    }

    /// Okunamayan duvar acik sayiliyor: engelliyorsa Windows baglanti
    /// beklenirken kendisi soruyor.
    ///
    /// `INetFwPolicy2` ve `netsh` kurulusun ilkesiyle kapatilmis duvari "acik"
    /// gosteriyor (olculdu); dogrusunu `IsPortAllowed` veriyor.
    pub fn firewall(port: u16) -> Firewall {
        let read = || -> windows::core::Result<Firewall> {
            let _com = Com::open();
            let exe = std::env::current_exe()?;
            let exe = BSTR::from(exe.to_string_lossy().as_ref());
            let (mut allowed, mut restricted) = (VARIANT::default(), VARIANT::default());
            // SAFETY: COM acik; sonuclar yereldeki iki degere yaziliyor.
            unsafe {
                let manager: INetFwMgr = CoCreateInstance(&NetFwMgr, None, CLSCTX_ALL)?;
                manager.IsPortAllowed(
                    &exe,
                    NET_FW_IP_VERSION_V4,
                    port.into(),
                    &BSTR::new(),
                    NET_FW_IP_PROTOCOL_TCP,
                    &mut allowed,
                    &mut restricted,
                )?;
                if bool::try_from(&allowed)? {
                    return Ok(Firewall::Open);
                }
                let policy: INetFwPolicy2 = CoCreateInstance(&NetFwPolicy2, None, CLSCTX_ALL)?;
                Ok(if policy.LocalPolicyModifyState()? == NET_FW_MODIFY_STATE_OK {
                    Firewall::Blocked
                } else {
                    Firewall::Locked
                })
            }
        };
        read().unwrap_or(Firewall::Open)
    }
}

#[cfg(unix)]
mod platform {
    use super::{choose, is_card, is_tunnel, Adapter, Firewall, Network};
    use std::ffi::CStr;
    use std::net::{IpAddr, Ipv4Addr, UdpSocket};

    pub fn address() -> Option<Ipv4Addr> {
        Some(choose(adapters())?.address)
    }

    /// Agin adi ve turu okunamiyor: macOS adi konum izniyle veriyor, Linux'ta
    /// ortak bir yol yok.
    pub fn current() -> Option<Network> {
        let Adapter { address, prefix, id, .. } = choose(adapters())?;
        Some(Network { address, prefix, id, name: String::new(), public: None })
    }

    /// macOS'un duvari acikken kendisi soruyor; Linux'unki kullanicinin elinde.
    pub fn firewall(_port: u16) -> Firewall {
        Firewall::Open
    }

    fn adapters() -> Vec<Adapter> {
        let route = default_address();
        let mut first = std::ptr::null_mut();
        // SAFETY: liste `first`e yaziliyor, asagida birakiliyor.
        if unsafe { libc::getifaddrs(&mut first) } != 0 {
            return Vec::new();
        }
        let mut found = Vec::new();
        let mut at = first;
        // SAFETY: liste null ile bitiyor ve birakilana kadar gecerli.
        while let Some(entry) = unsafe { at.as_ref() } {
            at = entry.ifa_next;
            let up = (libc::IFF_UP | libc::IFF_RUNNING) as libc::c_uint;
            // SAFETY: adres null degilse ailesi okunabiliyor.
            let v4 = !entry.ifa_addr.is_null()
                && i32::from(unsafe { (*entry.ifa_addr).sa_family }) == libc::AF_INET;
            if !v4 || entry.ifa_netmask.is_null() || entry.ifa_flags & up != up {
                continue;
            }
            // SAFETY: ailesi AF_INET: ikisi de `sockaddr_in`. Yalnizca adresi
            // okunuyor: macOS maskeyi sonundaki sifirlar olmadan veriyor.
            let read = |at: *const libc::sockaddr| unsafe {
                let address = &raw const (*at.cast::<libc::sockaddr_in>()).sin_addr.s_addr;
                u32::from_be(address.read_unaligned())
            };
            let address = Ipv4Addr::from(read(entry.ifa_addr));
            // SAFETY: ad NUL ile bitiyor.
            let id = unsafe { CStr::from_ptr(entry.ifa_name) }.to_string_lossy().into_owned();
            if is_tunnel(&id) {
                continue;
            }
            found.push(Adapter {
                address,
                prefix: read(entry.ifa_netmask).leading_ones() as u8,
                gateway: route == Some(address),
                hardware: is_card(&id),
                metric: found.len() as u32,
                id,
            });
        }
        // SAFETY: liste bizim, bir kez birakiliyor.
        unsafe { libc::freeifaddrs(first) };
        found
    }

    /// Disari giden baglantinin adresi. UDP soketini baglamak paket gondermiyor;
    /// hedef belgelere ayrilmis bir adres.
    fn default_address() -> Option<Ipv4Addr> {
        let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
        socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
        match socket.local_addr().ok()?.ip() {
            IpAddr::V4(ip) => Some(ip),
            IpAddr::V6(_) => None,
        }
    }
}

/// `en0`, `eth0`, `enp3s0`, `wlan0`: kablo ve Wi-Fi.
#[cfg(any(unix, test))]
fn is_card(name: &str) -> bool {
    ["en", "eth", "wl"].iter().any(|start| name.starts_with(start))
}

/// VPN; acikken varsayilan yol onun oluyor, ama baskalari oradan ulasamiyor.
#[cfg(any(unix, test))]
fn is_tunnel(name: &str) -> bool {
    ["utun", "tun", "tap", "wg", "ppp", "ipsec", "tailscale", "zt"]
        .iter()
        .any(|start| name.starts_with(start))
}

#[cfg(test)]
#[path = "network_tests.rs"]
mod tests;
