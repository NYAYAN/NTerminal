// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLanguage } from "../lib/i18n";
import { api } from "../lib/ipc";
import { useStore } from "../store/useStore";
import { SecurityPanel } from "./SecurityPanel";

const DEPO = { id: "c:\\is\\depo\\.git", path: "C:\\Is\\Depo" };
const recheckGit = vi.fn(async () => {});
const toast = vi.fn();

const open = async () => {
  render(<SecurityPanel />);
  await act(async () => {});
};

beforeEach(() => {
  setLanguage("tr");
  useStore.setState({ recheckGit, toast });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("güvenilen depo yokken bunu söylüyor", async () => {
  vi.spyOn(api, "gitTrustedRepos").mockResolvedValue([]);
  await open();
  expect(screen.getByText("Henüz güvenilen depo yok.")).toBeTruthy();
});

it("çıkarınca arka uca kimlik gidiyor, liste ve rozetler yenileniyor", async () => {
  vi.spyOn(api, "gitTrustedRepos").mockResolvedValueOnce([DEPO]).mockResolvedValue([]);
  const forget = vi.spyOn(api, "gitForgetRepo").mockResolvedValue(undefined);
  await open();
  expect(screen.getByText(DEPO.path)).toBeTruthy();

  fireEvent.click(screen.getByText("Çıkar"));
  await act(async () => {});
  expect(forget).toHaveBeenCalledWith(DEPO.id);
  expect(recheckGit).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(DEPO.path)).toBe(null);
});

it("çıkarılamazsa sebebi söyleniyor, depo listede kalıyor", async () => {
  vi.spyOn(api, "gitTrustedRepos").mockResolvedValue([DEPO]);
  vi.spyOn(api, "gitForgetRepo").mockRejectedValue("disk dolu");
  await open();

  fireEvent.click(screen.getByText("Çıkar"));
  await act(async () => {});
  expect(toast).toHaveBeenCalledWith("disk dolu", "err");
  expect(recheckGit).not.toHaveBeenCalled();
  expect(screen.getByText(DEPO.path)).toBeTruthy();
});
