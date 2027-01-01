import { isFullPage, settingsCover, useStore, type UiState } from "../store/useStore";

type PanelMode = UiState["panelMode"];

/**
 * Yan panelin kipleri ve Tüm sessionlar'ın düğmesi: açık olanın düğmesi basılı,
 * ikinci tık kapatıyor, başka kip açıksa ona geçiyor. Tam sayfanın altında
 * kalan panel açık sayılmıyor: düğmesi onu gösteriyor.
 */
export function usePanels() {
  const historyOpen = useStore((s) => s.ui.historyOpen);
  const panelMode = useStore((s) => s.ui.panelMode);
  const page = useStore((s) => s.ui.page);
  const column = useStore((s) => s.ui.column);
  const covered = useStore(settingsCover);
  const panelOn = (mode: PanelMode) =>
    !page && !covered && historyOpen && panelMode === mode;
  return {
    panelOn,
    boardOn: !isFullPage(page) && !covered && column === "sessions",
    togglePanel: (mode: PanelMode) =>
      useStore
        .getState()
        .setUi(panelOn(mode) ? { historyOpen: false } : { historyOpen: true, panelMode: mode }),
  };
}
