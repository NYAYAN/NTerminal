import { useEffect, useState } from "react";

import { formatClock } from "../lib/format";
import { sessions } from "../store/useStore";
import { useCompact } from "./useCompact";

/**
 * Çalışan komutun süresi, saniyede bir ("2:14:08"). Yalnızca Sıkı'nın komut
 * satırında: öbür tasarımlarda süre komut bitince bloğun sağında yazıyor.
 */
export function RunningTime({ tabId }: { tabId: string }) {
  const compact = useCompact();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!compact) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [compact]);

  const since = compact ? sessions.get(tabId)?.runningSince() : null;
  return since ? <span className="running-time">{formatClock(Date.now() - since)}</span> : null;
}
