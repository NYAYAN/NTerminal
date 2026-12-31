use super::*;

fn card(address: [u8; 4], gateway: bool, hardware: bool, metric: u32) -> Adapter {
    let address = Ipv4Addr::from(address);
    Adapter { address, prefix: 24, gateway, hardware, metric, id: address.to_string() }
}

fn chosen(cards: &[Adapter]) -> Option<String> {
    choose(cards.to_vec()).map(|card| card.id)
}

#[test]
fn verilecek_adres_gercek_agin_karti() {
    let wifi = card([192, 168, 1, 20], true, true, 40);
    let cable = card([192, 168, 2, 7], true, true, 25);
    // VPN acikken gecidi de onceligi de onun oluyor; adresini kimse acamaz.
    let vpn = card([10, 8, 0, 3], true, false, 1);
    // WSL ve Hyper-V'nin ic anahtari: gecidi yok.
    let wsl = card([172, 29, 16, 1], false, false, 15);
    // Iki bilgisayar arasinda duz kablo.
    let direct = card([10, 0, 0, 2], false, true, 5);

    assert_eq!(chosen(&[vpn.clone(), wsl.clone(), wifi.clone()]).as_deref(), Some("192.168.1.20"));
    assert_eq!(chosen(&[wifi.clone(), cable]).as_deref(), Some("192.168.2.7"));
    assert_eq!(chosen(&[direct.clone(), wifi]).as_deref(), Some("192.168.1.20"));
    assert_eq!(chosen(&[wsl.clone(), direct]).as_deref(), Some("10.0.0.2"));
    // Hyper-V'nin dis anahtari: gercek kartin adresi sanal kartin ustunde.
    assert_eq!(chosen(&[wsl.clone(), card([192, 168, 1, 20], true, false, 25)]).as_deref(), Some("192.168.1.20"));
    assert_eq!(chosen(&[wsl]), None);
}

#[test]
fn adres_alamamis_kart_secilmiyor() {
    let waiting = card([169, 254, 10, 1], true, true, 1);
    assert_eq!(chosen(&[waiting, card([127, 0, 0, 1], true, true, 1)]), None);
}

#[test]
fn yalniz_agdaki_ve_ozel_adresli_baglanabiliyor() {
    let network = |address: [u8; 4], prefix| Network {
        address: address.into(),
        prefix,
        id: String::new(),
        name: String::new(),
        public: None,
    };
    let home = network([192, 168, 1, 20], 24);
    for peer in ["192.168.1.99", "10.1.2.3", "172.16.0.9", "127.0.0.1", "::ffff:192.168.1.99"] {
        assert!(home.admits(peer.parse().unwrap()), "{peer}");
    }
    for peer in ["8.8.8.8", "172.32.0.1", "2001:db8::1", "::ffff:8.8.8.8"] {
        assert!(!home.admits(peer.parse().unwrap()), "{peer}");
    }
    // Gercek adres dagitan ag (universite): yalnizca kendi kesimi.
    let campus = network([144, 122, 5, 20], 22);
    assert!(campus.admits("144.122.7.1".parse().unwrap()));
    assert!(!campus.admits("144.122.8.1".parse().unwrap()));
    assert!(!network([144, 122, 5, 20], 32).admits("144.122.5.21".parse().unwrap()));
}

#[test]
fn unix_kart_adlari() {
    for name in ["en0", "enp3s0", "eth0", "wlan0", "wlp2s0"] {
        assert!(is_card(name) && !is_tunnel(name), "{name}");
    }
    for name in ["utun3", "tun0", "wg0", "ppp0", "tailscale0"] {
        assert!(is_tunnel(name) && !is_card(name), "{name}");
    }
    for name in ["bridge100", "docker0", "virbr0", "vmnet8", "lo0"] {
        assert!(!is_tunnel(name) && !is_card(name), "{name}");
    }
}

#[test]
fn guvenlik_duvari_izni_yalniz_bu_program_ve_bu_ag_icin() {
    let rule = rule(std::path::Path::new(r"C:\Program Files\N-Terminal\nterminal.exe"));
    assert_eq!(
        rule,
        "advfirewall firewall add rule name=\"N-Terminal\" dir=in action=allow \
         program=\"C:\\Program Files\\N-Terminal\\nterminal.exe\" protocol=TCP \
         remoteip=localsubnet profile=any"
    );
}

/// Bu bilgisayarin agi; bagli degilse `None`.
#[test]
fn bu_bilgisayarin_agi_okunuyor() {
    let Some(network) = current() else { return };
    assert_eq!(address(), Some(network.address));
    assert!((1..=32).contains(&network.prefix), "{network:?}");
    assert!(!network.address.is_loopback() && !network.id.is_empty());
    assert!(network.admits(network.address.into()));
    assert_eq!(current(), Some(network));
    let _ = firewall(5173);
}

/// `cargo test ag_okuma_suresi -- --ignored --nocapture`
#[test]
#[ignore = "olcum"]
fn ag_okuma_suresi() {
    for _ in 0..5 {
        let mut at = std::time::Instant::now();
        let mut took = || std::mem::replace(&mut at, std::time::Instant::now()).elapsed();
        let (address, one) = (address(), took());
        let (network, two) = (current(), took());
        let (firewall, three) = (firewall(5173), took());
        println!("adres {one:?} {address:?}\nag {two:?} {network:?}\nduvar {three:?} {firewall:?}");
    }
}
