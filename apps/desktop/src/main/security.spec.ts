import { createPinoLogger, type Logger } from "@repo/logging/logger";
import {
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

const openExternal = vi.fn<(url: string) => Promise<void>>();

vi.mock("electron", () => ({
  app: {},
  shell: { openExternal: (url: string) => openExternal(url) },
}));

const { openExternally, openSystemSettings } = await import("./security.js");

describe("openExternally", () => {
  const failure = new Error("No application found to open URL");
  let logger: Logger;
  let warn: MockInstance<Logger["warn"]>;
  let error: MockInstance<Logger["error"]>;

  beforeEach(() => {
    openExternal.mockReset();
    openExternal.mockRejectedValue(failure);
    logger = createPinoLogger({
      level: "fatal",
      bindings: {},
      destination: { write: vi.fn<(line: string) => void>() },
    });
    warn = vi.spyOn(logger, "warn");
    error = vi.spyOn(logger, "error");
  });

  it.each([
    [
      "https://ada:secret@files.example.com:8443/a/b?signature=abc#token=def",
      "https://files.example.com:8443",
    ],
    ["mailto:ada@example.com?subject=Hello", "mailto:"],
  ])(
    "opens %s as it is, and logs a failure as %s only",
    async (url, logged) => {
      openExternally(url, logger);

      await vi.waitFor(() => {
        expect(error).toHaveBeenCalledExactlyOnceWith(
          "failed to open an external URL",
          { url: logged, err: failure },
        );
      });
      expect(openExternal).toHaveBeenCalledExactlyOnceWith(url);
    },
  );

  it.each([
    ["file:///Users/ada/secret.txt", "file:"],
    ["smb://ada:secret@files.example.com/share", "smb:"],
    ["app://one-time-token/callback?code=abc", "app:"],
    ["not a url with a secret", null],
  ])("blocks %s, and logs it as %s only", (url, logged) => {
    openExternally(url, logger);

    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "blocked navigation to a non-web URL",
      { url: logged },
    );
    expect(openExternal).not.toHaveBeenCalled();
  });
});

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
