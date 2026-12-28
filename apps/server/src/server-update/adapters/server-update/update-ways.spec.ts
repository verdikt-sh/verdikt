import { describe, expect, it, vi } from "vitest";

import { UpdateWays } from "./update-ways";

const SECRET = "s".repeat(32);

function waysIn(environment: Record<string, string>): UpdateWays {
  return new UpdateWays((name) => environment[name] ?? null);
}

describe("UpdateWays", () => {
  it("leaves the server unable to update itself unless its host chose a way", () => {
    const ways = waysIn({
      K_SERVICE: "verdikt",
      VERDIKT_UPDATER_SECRET: SECRET,
    });

    expect(ways.validSettings()).toEqual({ VERDIKT_UPDATES: "none" });
    expect(ways.open({ info: vi.fn(), warn: vi.fn() }).way).toBe("none");
  });

  it.each([
    [{ VERDIKT_UPDATES: "compose", VERDIKT_UPDATER_SECRET: SECRET }, "compose"],
    [{ VERDIKT_UPDATES: "cloud-run", K_SERVICE: "verdikt" }, "cloud-run"],
  ])("opens the way the host chose: %j", (environment, way) => {
    expect(waysIn(environment).validSettings()).toEqual(environment);
    expect(waysIn(environment).open({ info: vi.fn(), warn: vi.fn() }).way).toBe(
      way,
    );
  });

  it.each([
    [{ VERDIKT_UPDATES: "watchtower" }, "no way to update the server"],
    [{ VERDIKT_UPDATES: "compose" }, "set VERDIKT_UPDATER_SECRET"],
    [
      { VERDIKT_UPDATES: "compose", VERDIKT_UPDATER_SECRET: "short" },
      "32 characters or more",
    ],
    [{ VERDIKT_UPDATES: "cloud-run" }, "does not run on Cloud Run"],
  ])("refuses settings that cannot work: %j", (environment, reason) => {
    expect(() => waysIn(environment).validSettings()).toThrow(reason);
  });
});
