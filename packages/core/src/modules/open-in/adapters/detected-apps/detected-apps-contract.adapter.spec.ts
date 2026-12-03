import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { DetectedAppsPort } from "@repo/core/modules/open-in/adapters/detected-apps/detected-apps.port";
import { FakeDetectedAppsAdapter } from "@repo/core/modules/open-in/adapters/detected-apps/fake-detected-apps.adapter";
import { LaunchServicesDetectedAppsAdapter } from "@repo/core/modules/open-in/adapters/detected-apps/launch-services-detected-apps.adapter";
import { PathDetectedAppsAdapter } from "@repo/core/modules/open-in/adapters/detected-apps/path-detected-apps.adapter";
import {
  LINUX_CATALOG,
  MACOS_CATALOG,
} from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import type {
  OpenInApp,
  OpenInCatalog,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

const EXECUTABLE = 0o755;

type Created = { apps: DetectedAppsPort; close: () => Promise<void> };

type Adapter = {
  name: string;
  catalog: OpenInCatalog;
  invented: OpenInApp;
  create: () => Promise<Created>;
  createFailing: (() => Promise<Created>) | null;
};

function appOf(catalog: OpenInCatalog, id: string): OpenInApp {
  const app = catalog.apps.find((entry) => entry.id === id);
  if (app === undefined) throw new Error(`no ${id} in the catalog`);
  return app;
}

async function launchServices(stopped: boolean): Promise<Created> {
  const bed = await bootRealProcessService();
  if (stopped) {
    await bed.service.stopAll();
  }
  return {
    apps: new LaunchServicesDetectedAppsAdapter(bed.service, bed.logger),
    close: bed.close,
  };
}

function onPath(): Promise<Created> {
  const folder = mkdtempSync(join(tmpdir(), "verdikt-detected-apps-"));
  const program = join(folder, "ptyxis");
  writeFileSync(program, "#!/bin/sh\n");
  chmodSync(program, EXECUTABLE);
  writeFileSync(join(folder, "code"), "not runnable\n");
  return Promise.resolve({
    apps: new PathDetectedAppsAdapter({
      whenUsable: () => Promise.resolve(),
      agentEnvironment: () => ({ PATH: `relative:${folder}` }),
    }),
    close: () => {
      rmSync(folder, { recursive: true, force: true });
      return Promise.resolve();
    },
  });
}

function fake(present: readonly string[] | null): Promise<Created> {
  return Promise.resolve({
    apps: new FakeDetectedAppsAdapter(present),
    close: () => Promise.resolve(),
  });
}

const ADAPTERS: Adapter[] = [
  ...(process.platform === "darwin"
    ? [
        {
          name: "LaunchServicesDetectedAppsAdapter",
          catalog: MACOS_CATALOG,
          invented: {
            ...appOf(MACOS_CATALOG, "zed"),
            id: "invented",
            bundleId: "dev.verdikt.no-such-app",
          },
          create: () => launchServices(false),
          createFailing: () => launchServices(true),
        },
      ]
    : []),
  {
    name: "PathDetectedAppsAdapter",
    catalog: LINUX_CATALOG,
    invented: { ...appOf(LINUX_CATALOG, "vscode"), id: "invented" },
    create: onPath,
    createFailing: null,
  },
  {
    name: "FakeDetectedAppsAdapter",
    catalog: MACOS_CATALOG,
    invented: { ...appOf(MACOS_CATALOG, "zed"), id: "invented" },
    create: () => fake(["terminal", "finder"]),
    createFailing: () => fake(null),
  },
];

describe.each(ADAPTERS)(
  "$name keeps the detected apps port's contract",
  ({ catalog, invented, create, createFailing }) => {
    const opened: Created[] = [];
    const finder = catalog.fileManager;
    const terminal = appOf(catalog, "terminal");

    async function open(made: Promise<Created>): Promise<DetectedAppsPort> {
      const created = await made;
      opened.push(created);
      return created.apps;
    }

    afterEach(async () => {
      await Promise.all(opened.splice(0).map((created) => created.close()));
    });

    it("finds the file manager and the terminal, by their ids, and not an app that is not there", async () => {
      const apps = await open(create());

      await expect(apps.detect([finder, invented, terminal])).resolves.toEqual([
        finder.id,
        terminal.id,
      ]);
    });

    it("answers an empty list when none of the apps is there", async () => {
      const apps = await open(create());

      await expect(apps.detect([invented])).resolves.toEqual([]);
    });

    it.runIf(createFailing !== null)(
      "answers null when the detection fails",
      async () => {
        const apps = await open(createFailing?.() ?? create());

        await expect(apps.detect([finder])).resolves.toBeNull();
      },
    );
  },
);
