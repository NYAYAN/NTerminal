import { useEffect, useState } from "react";

import { useT } from "../lib/i18n";
import { useStore } from "../store/useStore";
import { CloseMark } from "./CloseMark";

interface Props {
  value: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}

/**
 * Ortam değişkeni düzenleyici.
 *
 * Nesne yerine sıralı çift dizisi üzerinde çalışıyor: kullanıcı bir anahtarın
 * adını yazarken (henüz yarım) nesne anahtarı olarak kullanmak satırların
 * yerini değiştirir ve odak kaybolur.
 */
export function EnvEditor({ value, onChange }: Props) {
  const t = useT();
  const [pairs, setPairs] = useState<[string, string][]>(() => Object.entries(value));

  // Dışarıdan farklı bir kayıt seçilirse (profil/grup değişimi) tazele.
  useEffect(() => {
    setPairs(Object.entries(value));
    // value referansı her render'da değişebilir; içerik karşılaştırması yeterli.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(value)]);

  const commit = (next: [string, string][]) => {
    setPairs(next);
    const object: Record<string, string> = {};
    for (const [key, val] of next) {
      const name = key.trim();
      if (name) object[name] = val;
    }
    onChange(object);
  };

  return (
    <div className="env-editor">
      {pairs.map(([key, val], index) => (
        <div className="pair" key={index}>
          <input
            className="mono"
            placeholder={t("env.name")}
            value={key}
            onChange={(e) => {
              const next = [...pairs];
              next[index] = [e.target.value, val];
              commit(next);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <input
            className="mono"
            placeholder={t("env.value")}
            value={val}
            onChange={(e) => {
              const next = [...pairs];
              next[index] = [key, e.target.value];
              commit(next);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <button
            className="icon-btn danger"
            title={t("common.delete")}
            onClick={() => {
              // Bu da bir "sil": satir hemen kaydediliyor, geri alma yok.
              void useStore
                .getState()
                .askConfirm({
                  title: t("confirm.deleteEnvTitle"),
                  message: key.trim()
                    ? t("confirm.deleteEnvMessage", { name: key.trim() })
                    : t("confirm.deleteEnvUnnamed"),
                  confirmLabel: t("confirm.delete"),
                  danger: true,
                })
                .then((ok) => {
                  if (ok) commit(pairs.filter((_, i) => i !== index));
                });
            }}
          >
            <CloseMark />
          </button>
        </div>
      ))}
      <button className="outline" onClick={() => setPairs([...pairs, ["", ""]])}>
        {t("env.add")}
      </button>
    </div>
  );
}
