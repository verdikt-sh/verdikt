import { beforeEach, describe, expect, it, vi } from "vitest";

const openExternal = vi.fn<(url: string) => Promise<void>>();

vi.mock("electron", () => ({
  app: {},
  shell: { openExternal: (url: string) => openExternal(url) },
}));

const { openSystemSettings } = await import("./security.js");

describe("openSystemSettings", () => {
  beforeEach(() => {
    openExternal.mockReset();
    openExternal.mockResolvedValue();
  });

  it("opens a page of System Settings", async () => {
    await openSystemSettings(
      "x-apple.systempreferences:com.apple.preference.notifications?id=sh.verdikt.desktop",
    );

    expect(openExternal).toHaveBeenCalledExactlyOnceWith(
      "x-apple.systempreferences:com.apple.preference.notifications?id=sh.verdikt.desktop",
    );
  });

  it.each([
    "https://verdikt.sh",
    "file:///Applications/Calculator.app",
    "smb://attacker/share",
  ])("refuses %s, which is not a page of System Settings", async (url) => {
    await expect(openSystemSettings(url)).rejects.toThrow(
      "not a System Settings URL",
    );
    expect(openExternal).not.toHaveBeenCalled();
  });
});
