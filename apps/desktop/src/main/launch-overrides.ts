import { homedir, userInfo } from "node:os";
import { join, resolve } from "node:path";

import { testHomeProblem } from "./test-home.js";
import { shippedDataProblem } from "./user-data-override.js";

type LaunchPath = "home" | "appData" | "userData";

export type LaunchApp = {
  getPath(name: LaunchPath): string;
  setPath(name: LaunchPath, path: string): void;
  setAppLogsPath(path: string): void;
  setActivationPolicy(policy: "accessory"): void;
};

export type LaunchOverridesInput = {
  app: LaunchApp;
  env: NodeJS.ProcessEnv;
  dev: boolean;
  platform: NodeJS.Platform;
  productName: string;
};

export type LaunchOverrides =
  | { problem: string }
  | { problem: null; inactive: boolean; underTest: boolean };

export function applyLaunchOverrides({
  app,
  env,
  dev,
  platform,
  productName,
}: LaunchOverridesInput): LaunchOverrides {
  const testHome = env.VERDIKT_TEST_HOME;
  if (testHome) {
    const problem = testHomeProblem({
      expected: testHome,
      home: homedir(),
      realHome: userInfo().homedir,
    });
    if (problem !== null) {
      return { problem };
    }
    app.setPath("home", testHome);
    app.setPath(
      "appData",
      join(
        testHome,
        ...(platform === "darwin"
          ? ["Library", "Application Support"]
          : [".config"]),
      ),
    );
  }
  const userDataOverride = env.VERDIKT_USER_DATA_DIR;
  if (userDataOverride) {
    const problem = shippedDataProblem({
      userData: userDataOverride,
      appData: app.getPath("appData"),
    });
    if (problem !== null) {
      return { problem };
    }
  }
  const inactive = env.VERDIKT_INACTIVE === "1";
  if (inactive && platform === "darwin") {
    app.setActivationPolicy("accessory");
  }
  if (userDataOverride) {
    app.setPath("userData", resolve(userDataOverride));
  } else if (dev) {
    app.setPath("userData", join(app.getPath("appData"), productName));
  }
  if (userDataOverride || dev) {
    app.setAppLogsPath(join(app.getPath("userData"), "logs"));
  }
  return { problem: null, inactive, underTest: Boolean(testHome) };
}
