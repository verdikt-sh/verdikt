import { appOpeningOf } from "@repo/cli/app-opening";
import { describe, expect, it } from "vitest";

const env = {
  HOME: "/home/ada",
  ELECTRON_RUN_AS_NODE: "1",
  VERDIKT_COMMAND_APP: "/x",
  VERDIKT_COMMAND_HOME: "/y",
  VERDIKT_COMMAND_NAME: "verdikt-beta",
};

describe("appOpeningOf", () => {
  it("opens the bundle on a Mac, without what makes the app run as this command", () => {
    expect(
      appOpeningOf({
        app: "/Applications/Verdikt Beta.app/Contents/MacOS/Verdikt Beta",
        platform: "darwin",
        env,
      }),
    ).toEqual({
      command: "/usr/bin/open",
      args: ["/Applications/Verdikt Beta.app"],
      env: { HOME: "/home/ada" },
    });
  });

  it("starts the app itself elsewhere", () => {
    expect(
      appOpeningOf({ app: "/opt/Verdikt/verdikt", platform: "linux", env }),
    ).toEqual({
      command: "/opt/Verdikt/verdikt",
      args: [],
      env: { HOME: "/home/ada" },
    });
  });
});
