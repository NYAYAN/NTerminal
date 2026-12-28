//! Bildirim metninin XML'e konmasi. Gosterilmesi ve tiklama gercek
//! uygulamada denendi (NOTLAR.md §1.45).

use super::*;

#[test]
fn metin_xml_olarak_kacisli() {
    // Session adi kullanicinin ilk istemi olabiliyor: icinde isaretleme ve
    // terminal kacisi bulunabilir. Kacissiz `&` ya da ESC butun bildirimi
    // dusururdu, hata da arayuzde gorunmezdi.
    let xml = toast_xml(&Notice {
        tab_id: "tab-\"1".into(),
        title: "a & b".into(),
        lines: vec!["<toast>\"x\"\u{1b}[0m\n".into(), "şİ✳".into()],
    });
    assert!(xml.starts_with("<toast launch=\"tab-&quot;1\">"), "{xml}");
    assert!(xml.contains("<text>a &amp; b</text>"), "{xml}");
    assert!(xml.contains("<text>&lt;toast&gt;&quot;x&quot; [0m </text>"), "{xml}");
    assert!(xml.contains("<text>şİ✳</text>"), "{xml}");
    assert_eq!(xml.matches("<text>").count(), 3);
}
