import { Test } from "@nestjs/testing";
import { CoreConfigModule } from "@repo/core/modules/config/config.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("CoreConfigService", () => {
  it("refuses a database URL holding only whitespace, naming it", () => {
    const config = new CoreConfigService({ DATABASE_URL: "  \n " });

    expect(() => config.getDatabaseUrl()).toThrow(/DATABASE_URL/);
  });

  it("trims a required database URL", () => {
    const config = new CoreConfigService({
      DATABASE_URL: "   postgres://ledger.local:5432/app\n",
    });

    expect(config.getDatabaseUrl()).toBe("postgres://ledger.local:5432/app");
  });

  it("refuses a required value that is not a string", () => {
    const config = new CoreConfigService({ DATABASE_URL: 42 });

    expect(() => config.getDatabaseUrl()).toThrow(/DATABASE_URL/);
  });

  it("does not count development as production", () => {
    expect(
      new CoreConfigService({ NODE_ENV: "development" }).isProduction(),
    ).toBe(false);
  });

  it("counts production as production", () => {
    expect(
      new CoreConfigService({ NODE_ENV: "production" }).isProduction(),
    ).toBe(true);
  });

  it("reads the adapter mode, native by default", () => {
    expect(new CoreConfigService({}).getAdapterMode()).toBe("native");
    expect(
      new CoreConfigService({ VERDIKT_HOST_ADAPTERS: "fake" }).getAdapterMode(),
    ).toBe("fake");
  });

  it("reads the first launch mode, ask by default", () => {
    expect(new CoreConfigService({}).getFirstLaunchMode()).toBe("ask");
    expect(
      new CoreConfigService({
        VERDIKT_FIRST_LAUNCH: "skip",
      }).getFirstLaunchMode(),
    ).toBe("skip");
  });

  it("reads the platform the host runs on", () => {
    expect(new CoreConfigService({}).getHostPlatform()).toBe(process.platform);
  });

  it.each([
    ["darwin", "/usr/bin/open"],
    ["linux", "/usr/bin/xdg-open"],
  ] as const)(
    "reads the program that opens an app, on %s %s by default",
    (platform, opener) => {
      const config = new CoreConfigService({});
      vi.spyOn(config, "getHostPlatform").mockReturnValue(platform);

      expect(config.getOpenBin()).toBe(opener);
    },
  );

  it("reads the program that opens an app from the environment first", () => {
    expect(
      new CoreConfigService({
        VERDIKT_OPEN_BIN: "/tmp/fake-open",
      }).getOpenBin(),
    ).toBe("/tmp/fake-open");
  });

  it("reads how many fake cards the team catalog makes, none when unset", () => {
    expect(new CoreConfigService({}).getFakeTeamCount()).toBeNull();
    expect(
      new CoreConfigService({ VERDIKT_FAKE_TEAM: 5000 }).getFakeTeamCount(),
    ).toBe(5000);
  });

  it("refuses to read an unset SQLite path, naming it", () => {
    expect(() => new CoreConfigService({}).getSqlitePath()).toThrow(
      /VERDIKT_DB_PATH/,
    );
  });

  it("reads a set SQLite path", () => {
    expect(
      new CoreConfigService({
        VERDIKT_DB_PATH: " /srv/verdikt.sqlite ",
      }).getSqlitePath(),
    ).toBe("/srv/verdikt.sqlite");
  });

  it("gives no log level when none is set", () => {
    expect(new CoreConfigService({}).getLogLevel()).toBeNull();
    expect(
      new CoreConfigService({ LOG_LEVEL: "verbose" }).getLogLevel(),
    ).toBeNull();
    expect(new CoreConfigService({ LOG_LEVEL: "error" }).getLogLevel()).toBe(
      "error",
    );
  });

  it("caps the conversations the server keeps at 20 GB when unset, and at nothing when set to 0", () => {
    expect(new CoreConfigService({}).getConversationsMaxBytes()).toBe(
      20_000_000_000,
    );
    expect(
      new CoreConfigService({
        VERDIKT_CONVERSATIONS_MAX_GB: 0.5,
      }).getConversationsMaxBytes(),
    ).toBe(500_000_000);
    expect(
      new CoreConfigService({
        VERDIKT_CONVERSATIONS_MAX_GB: 0,
      }).getConversationsMaxBytes(),
    ).toBe(0);
  });

  it("alerts about a full disk unless the operator turned it off", () => {
    expect(new CoreConfigService({}).getDiskAlert()).toBe(true);
    expect(
      new CoreConfigService({ VERDIKT_DISK_ALERT: "off" }).getDiskAlert(),
    ).toBe(false);
  });

  it("keeps the blobs on disk by default, and in the store it is given", () => {
    expect(new CoreConfigService({}).getBlobStore()).toBe("disk");
    expect(
      new CoreConfigService({ VERDIKT_BLOB_STORE: "gcs" }).getBlobStore(),
    ).toBe("gcs");
  });

  it("reads the bucket of the blob store, and refuses an unset one, naming it", () => {
    expect(
      new CoreConfigService({
        VERDIKT_GCS_BUCKET: "northwind-blobs",
      }).getGcsBucket(),
    ).toBe("northwind-blobs");
    expect(() => new CoreConfigService({}).getGcsBucket()).toThrow(
      /VERDIKT_GCS_BUCKET/,
    );
  });

  it("converts the port to a number, 3000 when unset", () => {
    expect(new CoreConfigService({ PORT: "5173" }).getPort()).toBe(5173);
    expect(new CoreConfigService({ PORT: 8080 }).getPort()).toBe(8080);
    expect(new CoreConfigService({}).getPort()).toBe(3000);
  });

  it("trusts no proxy when TRUSTED_PROXIES is unset or blank", () => {
    expect(new CoreConfigService({}).getTrustedProxies()).toBe(false);
    expect(
      new CoreConfigService({ TRUSTED_PROXIES: "  " }).getTrustedProxies(),
    ).toBe(false);
  });

  it("reads a hop count from TRUSTED_PROXIES", () => {
    expect(
      new CoreConfigService({ TRUSTED_PROXIES: "1" }).getTrustedProxies(),
    ).toBe(1);
  });

  it("reads a list of addresses from TRUSTED_PROXIES", () => {
    expect(
      new CoreConfigService({
        TRUSTED_PROXIES: " loopback, 10.0.0.0/8 ,,",
      }).getTrustedProxies(),
    ).toEqual(["loopback", "10.0.0.0/8"]);
  });

  it("defaults the app version", () => {
    expect(new CoreConfigService({}).getAppVersion()).toBe("0.0.0");
    expect(
      new CoreConfigService({ VERDIKT_APP_VERSION: "3.1.0" }).getAppVersion(),
    ).toBe("3.1.0");
  });

  it("reads the public URL and the organization name, which a server needs", () => {
    const config = new CoreConfigService({
      VERDIKT_PUBLIC_URL: "https://verdikt.northwind.dev",
      VERDIKT_ORGANIZATION_NAME: "Northwind",
    });

    expect(config.getPublicUrl()).toBe("https://verdikt.northwind.dev");
    expect(config.getOrganizationName()).toBe("Northwind");
    expect(() => new CoreConfigService({}).getPublicUrl()).toThrow(
      /VERDIKT_PUBLIC_URL/,
    );
    expect(() => new CoreConfigService({}).getOrganizationName()).toThrow(
      /VERDIKT_ORGANIZATION_NAME/,
    );
  });

  it("reads no organisation plugin repository when none is set", () => {
    expect(
      new CoreConfigService({}).getOrganizationPluginRepository(),
    ).toBeNull();
  });

  it("reads the organisation plugin repository the server publishes", () => {
    expect(
      new CoreConfigService({
        VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY: "northwind/agent-skills",
      }).getOrganizationPluginRepository(),
    ).toBe("northwind/agent-skills");
  });

  it("clones the organisation plugin from GitHub by default", () => {
    expect(new CoreConfigService({}).getOrganizationPluginOrigin()).toBe(
      "https://github.com",
    );
  });

  it("clones the organisation plugin from the origin it is given", () => {
    expect(
      new CoreConfigService({
        VERDIKT_ORGANIZATION_PLUGIN_ORIGIN: "file:///tmp/plugins",
      }).getOrganizationPluginOrigin(),
    ).toBe("file:///tmp/plugins");
  });

  it("overrides no compatibility by default", () => {
    expect(new CoreConfigService({}).getCompatibilityOverride()).toEqual({
      protocol: null,
      minAppProtocol: null,
      minAppVersion: null,
    });
  });

  it("reads the compatibility a test server announces", () => {
    expect(
      new CoreConfigService({
        VERDIKT_COMPAT_PROTOCOL: 4,
        VERDIKT_COMPAT_MIN_APP_PROTOCOL: "3",
        VERDIKT_COMPAT_MIN_APP_VERSION: "0.4.0",
      }).getCompatibilityOverride(),
    ).toEqual({ protocol: 4, minAppProtocol: 3, minAppVersion: "0.4.0" });
  });

  it("defaults the release channel to dev", () => {
    expect(new CoreConfigService({}).getReleaseChannel()).toBe("dev");
    expect(
      new CoreConfigService({
        VERDIKT_APP_CHANNEL: "stable",
      }).getReleaseChannel(),
    ).toBe("stable");
  });
});

describe("CoreConfigModule", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("exposes a CoreConfigService reading the loaded record", async () => {
    const module = await Test.createTestingModule({
      imports: [
        CoreConfigModule.forRoot({
          configOptions: {
            ignoreEnvFile: true,
            skipProcessEnv: true,
            load: [
              () => ({ VERDIKT_DB_PATH: "/data/inbox.sqlite", PORT: "7001" }),
            ],
          },
        }),
      ],
    }).compile();

    const config = module.get(CoreConfigService);
    expect(config.getSqlitePath()).toBe("/data/inbox.sqlite");
    expect(config.getPort()).toBe(7001);
  });

  it("fails to build when a required key is missing", async () => {
    vi.stubEnv("VERDIKT_DB_PATH", undefined);

    await expect(
      Test.createTestingModule({
        imports: [
          CoreConfigModule.forRoot({
            requiredKeys: ["VERDIKT_DB_PATH"],
            configOptions: {
              ignoreEnvFile: true,
              skipProcessEnv: true,
              load: [() => ({})],
            },
          }),
        ],
      }).compile(),
    ).rejects.toThrow(/VERDIKT_DB_PATH/);
  });

  it("starts when the required key is in the environment", async () => {
    vi.stubEnv("VERDIKT_DB_PATH", "/data/ok.sqlite");

    const module = await Test.createTestingModule({
      imports: [
        CoreConfigModule.forRoot({
          requiredKeys: ["VERDIKT_DB_PATH"],
          configOptions: { ignoreEnvFile: true },
        }),
      ],
    }).compile();

    expect(module.get(CoreConfigService).getSqlitePath()).toBe(
      "/data/ok.sqlite",
    );
  });
  it.each(["", "  "])(
    "reads no organisation plugin repository when the environment sets it to %j",
    async (blank) => {
      vi.stubEnv("VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY", blank);

      const module = await Test.createTestingModule({
        imports: [
          CoreConfigModule.forRoot({ configOptions: { ignoreEnvFile: true } }),
        ],
      }).compile();

      expect(
        module.get(CoreConfigService).getOrganizationPluginRepository(),
      ).toBeNull();
    },
  );
});
