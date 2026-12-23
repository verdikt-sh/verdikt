import { CommandBus, CqrsModule, EventBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { FakeOrganisationPluginAdapter } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/fake-organisation-plugin.adapter";
import { ORGANISATION_PLUGIN_PORT } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/organisation-plugin.port";
import { RefreshOrganisationPluginCommand } from "@repo/core/modules/organisation-plugin/commands/refresh-organisation-plugin/refresh-organisation-plugin.command";
import { CoreOrganisationPluginModule } from "@repo/core/modules/organisation-plugin/organisation-plugin.module";
import {
  FETCH_RETRY_MS,
  OrganisationPluginService,
} from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerService } from "@repo/core/modules/server/server.service";
import { OrganisationLeftEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-left.event";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  type FakeClockAdapter,
  FakeLoggerAdapter,
  FakeShellEnvironmentAdapter,
  InMemoryDatabaseDialectAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import {
  PLUGIN_CLONE,
  PLUGIN_DATA_PATH,
  PLUGIN_ORGANISATION,
  PLUGIN_ORGANISATION_ID,
  PLUGIN_REPOSITORY,
  PluginServerStub,
} from "@repo/core/test-utils/organisation-plugin-testing";
import {
  CONNECTED_ORGANISATION_ID,
  soloServerModules,
} from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, describe, expect, it, vi } from "vitest";

const REPOSITORY = PLUGIN_REPOSITORY;
const CLONE = PLUGIN_CLONE;
const TEN_MINUTES = 10 * 60 * 1000;
const CLONES = "/data/organisation-plugins";
const CONTOSO_ID = "0193f5a0-7c1e-7a00-8000-000000000002";
const CONTOSO_CLONE = `${CLONES}/${CONTOSO_ID}/northwind/agent-skills`;

interface Bed {
  module: TestingModule;
  service: OrganisationPluginService;
  plugins: FakeOrganisationPluginAdapter;
  server: PluginServerStub;
  clock: FakeClockAdapter;
  logger: FakeLoggerAdapter;
}

interface Prepared {
  plugins: FakeOrganisationPluginAdapter;
  server: PluginServerStub;
}

async function boot(
  prepare: (prepared: Prepared) => void = () => undefined,
): Promise<Bed> {
  const plugins = new FakeOrganisationPluginAdapter();
  const server = new PluginServerStub();
  prepare({ plugins, server });
  const { module, clock, logger } = await createCoreTestingModule({
    dialect: new InMemoryDatabaseDialectAdapter(),
    migrations: sqliteMigrations,
    env: {
      VERDIKT_HOST_ADAPTERS: "fake",
      VERDIKT_DB_PATH: PLUGIN_DATA_PATH,
    },
    imports: [
      CqrsModule.forRoot(),
      CoreProcessModule.forRoot({ watchdogArgs: [] }),
      ...soloServerModules(),
      CoreOrganisationPluginModule,
    ],
    overrides: [
      { provide: ORGANISATION_PLUGIN_PORT, useValue: plugins },
      { provide: ServerService, useValue: server },
      {
        provide: SHELL_ENVIRONMENT_PORT,
        useValue: new FakeShellEnvironmentAdapter(),
      },
    ],
  });
  await module.init();
  return {
    module,
    service: module.get(OrganisationPluginService),
    plugins,
    server,
    clock,
    logger,
  };
}

function published({ plugins }: Prepared): void {
  plugins.publish(REPOSITORY, { namespace: "northwind" });
}

function signedOut({ plugins, server }: Prepared): void {
  published({ plugins, server });
  server.signedIn = false;
}

describe("OrganisationPluginService", () => {
  let bed: Bed;

  afterEach(async () => {
    await bed.module.close();
  });

  it("has no plugin folder before the plugin is cloned", async () => {
    bed = await boot(signedOut);
    bed.server.signedIn = true;

    expect(await bed.service.folder(CONNECTED_ORGANISATION_ID)).toBeNull();
  });

  it("never reaches the network to find the plugin folder", async () => {
    bed = await boot(signedOut);
    bed.server.signedIn = true;

    await bed.service.folder(CONNECTED_ORGANISATION_ID);

    expect(bed.plugins.fetches).toEqual([]);
  });

  it("clones the plugin the server publishes into the app's data as the app starts", async () => {
    bed = await boot(published);

    await bed.service.refresh();

    expect(bed.plugins.fetches).toEqual([REPOSITORY]);
    expect(await bed.service.folder(CONNECTED_ORGANISATION_ID)).toEqual({
      path: CLONE,
      namespace: "northwind",
      repository: REPOSITORY,
      organisation: PLUGIN_ORGANISATION,
    });
  });

  it("clones the plugin once signed in to a server that publishes one", async () => {
    bed = await boot(signedOut);
    bed.server.signedIn = true;

    await bed.service.refresh();

    expect(
      (await bed.service.folder(CONNECTED_ORGANISATION_ID))?.namespace,
    ).toBe("northwind");
  });

  it("fetches the plugin as soon as the server state changes", async () => {
    bed = await boot(signedOut);
    bed.server.signedIn = true;

    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));

    await vi.waitFor(() => {
      expect(bed.plugins.fetches).toEqual([REPOSITORY]);
    });
  });

  it("fetches the plugin again every ten minutes while the app runs", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      bed = await boot(published);
      await vi.waitFor(() => {
        expect(bed.plugins.fetches).toEqual([REPOSITORY]);
      });
      bed.plugins.publish(REPOSITORY, { namespace: "acme" });

      bed.clock.advance(TEN_MINUTES);
      vi.advanceTimersByTime(TEN_MINUTES);

      await vi.waitFor(() => {
        expect(bed.plugins.fetches).toEqual([REPOSITORY, REPOSITORY]);
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("fetches the plugin when a screen asks for it, without waiting for the fetch", async () => {
    bed = await boot(signedOut);
    bed.server.signedIn = true;

    await expect(
      bed.module
        .get(CommandBus)
        .execute(new RefreshOrganisationPluginCommand()),
    ).resolves.toBeUndefined();

    await vi.waitFor(() => {
      expect(bed.plugins.fetches).toEqual([REPOSITORY]);
    });
  });

  it("fetches the plugin at most once in ten minutes", async () => {
    bed = await boot(published);
    await bed.service.refresh();
    bed.plugins.publish(REPOSITORY, { namespace: "acme" });

    bed.clock.advance(TEN_MINUTES - 1);
    await bed.service.refresh();

    expect(bed.plugins.fetches).toEqual([REPOSITORY]);
    expect(
      (await bed.service.folder(CONNECTED_ORGANISATION_ID))?.namespace,
    ).toBe("northwind");
  });

  it("updates the clone once ten minutes have passed", async () => {
    bed = await boot(published);
    await bed.service.refresh();
    bed.plugins.publish(REPOSITORY, { namespace: "acme" });

    bed.clock.advance(TEN_MINUTES);
    await bed.service.refresh();

    expect(bed.plugins.fetches).toEqual([REPOSITORY, REPOSITORY]);
    expect(
      (await bed.service.folder(CONNECTED_ORGANISATION_ID))?.namespace,
    ).toBe("acme");
  });

  it("fetches once for refreshes asked while one runs", async () => {
    bed = await boot(signedOut);
    bed.server.signedIn = true;

    await Promise.all([bed.service.refresh(), bed.service.refresh()]);

    expect(bed.plugins.fetches).toEqual([REPOSITORY]);
  });

  it("clones a new repository at once when the server publishes another", async () => {
    bed = await boot(published);
    await bed.service.refresh();
    bed.plugins.publish("acme/skills", { namespace: "acme" });

    bed.server.pluginRepository = "acme/skills";
    await bed.service.refresh();

    expect(await bed.service.folder(CONNECTED_ORGANISATION_ID)).toEqual({
      path: `/data/organisation-plugins/${PLUGIN_ORGANISATION_ID}/acme/skills`,
      namespace: "acme",
      repository: "acme/skills",
      organisation: PLUGIN_ORGANISATION,
    });
  });

  it("fetches nothing when the server publishes no plugin", async () => {
    bed = await boot(({ server }) => {
      server.pluginRepository = null;
    });

    await bed.service.refresh();

    expect(bed.plugins.fetches).toEqual([]);
    expect(await bed.service.folder(CONNECTED_ORGANISATION_ID)).toBeNull();
  });

  it("has no plugin folder once signed out of the server", async () => {
    bed = await boot(published);
    const { service, server } = bed;
    await service.refresh();

    server.signedIn = false;

    expect(await service.folder(CONNECTED_ORGANISATION_ID)).toBeNull();
  });

  it("logs a clone that fails and still has no plugin folder", async () => {
    bed = await boot();

    await bed.service.refresh();

    expect(await bed.service.folder(CONNECTED_ORGANISATION_ID)).toBeNull();
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        message: "the organisation plugin could not be fetched",
      }),
    );
  });

  it("tries a failed clone again after a short wait, not ten minutes later", async () => {
    bed = await boot();
    await bed.service.refresh();
    bed.plugins.publish(REPOSITORY, { namespace: "northwind" });

    bed.clock.advance(FETCH_RETRY_MS - 1);
    await bed.service.refresh();
    expect(bed.plugins.fetches).toEqual([REPOSITORY]);

    bed.clock.advance(1);
    await bed.service.refresh();
    expect(bed.plugins.fetches).toEqual([REPOSITORY, REPOSITORY]);
    expect(
      (await bed.service.folder(CONNECTED_ORGANISATION_ID))?.namespace,
    ).toBe("northwind");
  });

  it("tries a failed clone of the app's start again on its own after a short wait", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      bed = await boot();
      await vi.waitFor(() => {
        expect(bed.plugins.fetches).toEqual([REPOSITORY]);
      });
      bed.plugins.publish(REPOSITORY, { namespace: "northwind" });

      bed.clock.advance(FETCH_RETRY_MS);
      await vi.advanceTimersByTimeAsync(FETCH_RETRY_MS);

      await vi.waitFor(() => {
        expect(bed.plugins.fetches).toEqual([REPOSITORY, REPOSITORY]);
      });
      expect(
        (await bed.service.folder(CONNECTED_ORGANISATION_ID))?.namespace,
      ).toBe("northwind");
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits on the repository it fetches now, not on another one that failed before", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      bed = await boot(published);
      const { module, plugins, server, service, clock } = bed;
      const commands = module.get(CommandBus);
      await vi.waitFor(() => {
        expect(plugins.fetches).toEqual([REPOSITORY]);
      });
      server.pluginRepository = "acme/skills";
      await commands.execute(new RefreshOrganisationPluginCommand());
      await vi.waitFor(() => {
        expect(plugins.fetches).toEqual([REPOSITORY, "acme/skills"]);
      });
      server.pluginRepository = REPOSITORY;
      const refresh = vi.spyOn(service, "refresh");

      await commands.execute(new RefreshOrganisationPluginCommand());
      for (let tick = 0; tick < 4; tick += 1) {
        clock.advance(FETCH_RETRY_MS);
        await vi.advanceTimersByTimeAsync(FETCH_RETRY_MS);
      }

      expect(refresh.mock.calls.length).toBeLessThanOrEqual(3);
      expect(plugins.fetches).toEqual([REPOSITORY, "acme/skills"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tries each organisation's failed fetch again at its own time, when another one fails in between", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      bed = await boot();
      const { plugins, server, clock, module } = bed;
      const wait = async (ms: number): Promise<void> => {
        clock.advance(ms);
        await vi.advanceTimersByTimeAsync(ms);
      };
      const northwind = await server.connections();
      await vi.waitFor(() => {
        expect(plugins.fetches).toHaveLength(1);
      });
      await wait(FETCH_RETRY_MS);
      await vi.waitFor(() => {
        expect(plugins.fetches).toHaveLength(2);
      });
      const contoso = northwind.map((connection) => ({
        ...connection,
        orgId: CONTOSO_ID,
        session: { ...connection.session, pluginRepository: "contoso/skills" },
      }));
      const both = [...northwind, ...contoso];
      vi.spyOn(server, "connections").mockResolvedValue(both);
      vi.spyOn(server, "connection").mockImplementation(async (orgId) =>
        Promise.resolve(both.find((one) => one.orgId === orgId) ?? null),
      );
      plugins.publish("contoso/skills", { namespace: "contoso" });
      vi.spyOn(plugins, "clone").mockResolvedValueOnce(false);
      module
        .get(EventBus)
        .publish(new ServerStateChangedEvent(CONTOSO_ID, true));
      await vi.waitFor(() => {
        expect(plugins.clone).toHaveBeenCalledTimes(1);
      });

      await wait(FETCH_RETRY_MS);
      await wait(FETCH_RETRY_MS);

      expect(plugins.fetches).toEqual([
        REPOSITORY,
        REPOSITORY,
        "contoso/skills",
        REPOSITORY,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits twice as long after each failed fetch in a row, at most ten minutes", async () => {
    bed = await boot();
    await bed.service.refresh();
    bed.clock.advance(FETCH_RETRY_MS);
    await bed.service.refresh();

    bed.clock.advance(2 * FETCH_RETRY_MS - 1);
    await bed.service.refresh();
    expect(bed.plugins.fetches).toHaveLength(2);
    bed.clock.advance(1);
    await bed.service.refresh();
    expect(bed.plugins.fetches).toHaveLength(3);

    for (let failed = 3; failed < 12; failed += 1) {
      bed.clock.advance(TEN_MINUTES);
      await bed.service.refresh();
    }
    expect(bed.plugins.fetches).toHaveLength(12);
  });

  it("counts a fetch that throws as failed, and tries again after a short wait", async () => {
    bed = await boot(signedOut);
    bed.server.signedIn = true;
    vi.spyOn(bed.plugins, "clone").mockRejectedValueOnce(
      new Error("no space left on the disk"),
    );

    await expect(bed.service.refresh()).rejects.toThrow(/no space/u);
    bed.clock.advance(FETCH_RETRY_MS);
    await bed.service.refresh();

    expect(
      (await bed.service.folder(CONNECTED_ORGANISATION_ID))?.namespace,
    ).toBe("northwind");
  });

  it("logs a refresh that throws instead of leaving it unhandled", async () => {
    bed = await boot(signedOut);
    bed.server.signedIn = true;
    vi.spyOn(bed.plugins, "clone").mockRejectedValue(
      new Error("no space left on the disk"),
    );

    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));

    await vi.waitFor(() => {
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          level: "warn",
          message: "the organisation plugin could not be refreshed",
        }),
      );
    });
  });

  it("tells who listens once the plugin changed on disk", async () => {
    bed = await boot(signedOut);
    bed.server.signedIn = true;
    let told = 0;
    bed.service.onUpdated(() => {
      told += 1;
    });

    await bed.service.refresh();

    expect(told).toBe(1);
  });

  it("stops telling a listener that left", async () => {
    bed = await boot(signedOut);
    bed.server.signedIn = true;
    let told = 0;
    const leave = bed.service.onUpdated(() => {
      told += 1;
    });

    leave();
    await bed.service.refresh();

    expect(told).toBe(0);
  });

  it("tells nobody when the fetch fails", async () => {
    bed = await boot(({ server }) => {
      server.signedIn = false;
    });
    bed.server.signedIn = true;
    let told = 0;
    bed.service.onUpdated(() => {
      told += 1;
    });

    await bed.service.refresh();

    expect(told).toBe(0);
  });

  it("removes the plugin of an organisation left, and keeps another organisation's", async () => {
    bed = await boot(published);
    await bed.service.refresh();
    await bed.plugins.clone({ repository: REPOSITORY, folder: CONTOSO_CLONE });

    bed.module
      .get(EventBus)
      .publish(new OrganisationLeftEvent(PLUGIN_ORGANISATION_ID));

    await vi.waitFor(async () => {
      expect(await bed.plugins.folders(CLONES)).toEqual([CONTOSO_ID]);
    });
    expect(await bed.plugins.namespace(CLONE)).toBeNull();
  });

  it("removes at start the plugins of the organisations it holds no session of", async () => {
    bed = await boot(({ plugins, server }) => {
      signedOut({ plugins, server });
      void plugins.clone({ repository: REPOSITORY, folder: CONTOSO_CLONE });
    });

    await vi.waitFor(async () => {
      expect(await bed.plugins.folders(CLONES)).toEqual([]);
    });
  });

  it("keeps at start the plugins of the organisations whose session the keychain cannot read", async () => {
    bed = await boot(({ plugins, server }) => {
      signedOut({ plugins, server });
      server.unreadable = true;
      void plugins.clone({ repository: REPOSITORY, folder: CONTOSO_CLONE });
    });

    await bed.service.sweep();

    expect(await bed.plugins.folders(CLONES)).toEqual([CONTOSO_ID]);
  });

  it("keeps at start the plugins of an organisation whose session the keychain cannot read beside one it is signed in to", async () => {
    bed = await boot(({ plugins, server }) => {
      published({ plugins, server });
      server.unreadable = true;
      void plugins.clone({ repository: REPOSITORY, folder: CONTOSO_CLONE });
    });

    await bed.service.sweep();

    expect(await bed.plugins.folders(CLONES)).toContain(CONTOSO_ID);
  });
});
