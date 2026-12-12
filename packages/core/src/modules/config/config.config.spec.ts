import {
  hostPlatformOf,
  validateCoreEnvironment,
  validateHostEnvironment,
  validateServerEnvironment,
} from "@repo/core/modules/config/config.config";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("hostPlatformOf", () => {
  it("names macOS and Linux as Node does", () => {
    expect(hostPlatformOf("darwin")).toBe("darwin");
    expect(hostPlatformOf("linux")).toBe("linux");
  });

  it("refuses a platform the host does not run on, naming it", () => {
    expect(() => hostPlatformOf("win32")).toThrow(
      "The host runs on darwin and linux only, not on win32.",
    );
  });
});

describe("validateCoreEnvironment", () => {
  it("fills every default from an empty environment", () => {
    expect(validateCoreEnvironment({}, [])).toEqual({
      NODE_ENV: "production",
      PORT: 3000,
      VERDIKT_APP_VERSION: "0.0.0",
      VERDIKT_APP_CHANNEL: "dev",
      VERDIKT_HOST_ADAPTERS: "native",
      VERDIKT_HOST_START: "app",
      VERDIKT_SHELL_ENV: "skip",
      VERDIKT_FIRST_LAUNCH: "ask",
      VERDIKT_ORGANIZATION_PLUGIN_ORIGIN: "https://github.com",
      VERDIKT_BLOB_STORE: "disk",
      VERDIKT_BLOB_DIR: "/var/lib/verdikt/blobs",
      VERDIKT_CONVERSATIONS_MAX_GB: 20,
      VERDIKT_DISK_ALERT: "on",
    });
  });

  it("reads the cap on the conversations the server keeps, and refuses a negative one", () => {
    expect(
      validateCoreEnvironment({ VERDIKT_CONVERSATIONS_MAX_GB: "0.5" }, [])
        .VERDIKT_CONVERSATIONS_MAX_GB,
    ).toBe(0.5);
    expect(() =>
      validateCoreEnvironment({ VERDIKT_CONVERSATIONS_MAX_GB: "-1" }, []),
    ).toThrow(/VERDIKT_CONVERSATIONS_MAX_GB/);
  });

  it("reads where the server keeps its blobs, an absolute path, and refuses a relative one", () => {
    expect(
      validateCoreEnvironment({ VERDIKT_BLOB_DIR: "/srv/blobs" }, [])
        .VERDIKT_BLOB_DIR,
    ).toBe("/srv/blobs");
    expect(() =>
      validateCoreEnvironment({ VERDIKT_BLOB_DIR: "blobs" }, []),
    ).toThrow(/VERDIKT_BLOB_DIR/);
  });

  it("reads which blob store the server uses, and refuses one it does not know", () => {
    expect(
      validateCoreEnvironment({ VERDIKT_BLOB_STORE: " gcs " }, [])
        .VERDIKT_BLOB_STORE,
    ).toBe("gcs");
    expect(
      validateCoreEnvironment({ VERDIKT_BLOB_STORE: "" }, [])
        .VERDIKT_BLOB_STORE,
    ).toBe("disk");
    expect(() =>
      validateCoreEnvironment({ VERDIKT_BLOB_STORE: "s3" }, []),
    ).toThrow(/VERDIKT_BLOB_STORE/);
  });

  it("reads which program opens an app, an absolute path, and refuses a bare name", () => {
    expect(
      validateCoreEnvironment({ VERDIKT_OPEN_BIN: "/tmp/fake-open" }, [])
        .VERDIKT_OPEN_BIN,
    ).toBe("/tmp/fake-open");
    expect(() =>
      validateCoreEnvironment({ VERDIKT_OPEN_BIN: "open" }, []),
    ).toThrow(/VERDIKT_OPEN_BIN/);
  });

  it("reads whether the first launch is asked or skipped, and refuses anything else", () => {
    expect(
      validateCoreEnvironment({ VERDIKT_FIRST_LAUNCH: "skip" }, [])
        .VERDIKT_FIRST_LAUNCH,
    ).toBe("skip");
    expect(() =>
      validateCoreEnvironment({ VERDIKT_FIRST_LAUNCH: "never" }, []),
    ).toThrow(/VERDIKT_FIRST_LAUNCH/);
  });

  it("reads how many fake team cards the catalog makes, none when unset", () => {
    expect(validateCoreEnvironment({}, []).VERDIKT_FAKE_TEAM).toBeUndefined();
    expect(
      validateCoreEnvironment({ VERDIKT_FAKE_TEAM: "5000" }, [])
        .VERDIKT_FAKE_TEAM,
    ).toBe(5000);
    expect(() =>
      validateCoreEnvironment({ VERDIKT_FAKE_TEAM: "-1" }, []),
    ).toThrow(/VERDIKT_FAKE_TEAM/);
  });

  it("reads whether the host starts with the app or again under it, and refuses anything else", () => {
    expect(
      validateCoreEnvironment({ VERDIKT_HOST_START: "restart" }, [])
        .VERDIKT_HOST_START,
    ).toBe("restart");
    expect(() =>
      validateCoreEnvironment({ VERDIKT_HOST_START: "crash" }, []),
    ).toThrow(/VERDIKT_HOST_START/);
  });

  it("reads the login shell only when told to", () => {
    expect(
      validateCoreEnvironment({ VERDIKT_SHELL_ENV: "read" }, [])
        .VERDIKT_SHELL_ENV,
    ).toBe("read");
    expect(() =>
      validateCoreEnvironment({ VERDIKT_SHELL_ENV: "maybe" }, []),
    ).toThrow(/VERDIKT_SHELL_ENV/);
  });

  it("turns a numeric port string into a number", () => {
    expect(validateCoreEnvironment({ PORT: "8443" }, []).PORT).toBe(8443);
  });

  it("accepts a port given as a number", () => {
    expect(validateCoreEnvironment({ PORT: 0 }, []).PORT).toBe(0);
  });

  it("names every missing required key in one error, in the given order", () => {
    expect(() =>
      validateCoreEnvironment({ VERDIKT_DB_PATH: " \t " }, [
        "VERDIKT_DB_PATH",
        "DATABASE_URL",
      ]),
    ).toThrow(/VERDIKT_DB_PATH, DATABASE_URL/);
  });

  it("rejects an unknown NODE_ENV and names it", () => {
    expect(() => validateCoreEnvironment({ NODE_ENV: "staging" }, [])).toThrow(
      /NODE_ENV/,
    );
  });

  it("returns a required DATABASE_URL that is set", () => {
    const env = validateCoreEnvironment(
      { DATABASE_URL: "postgres://db.internal/verdikt" },
      ["DATABASE_URL"],
    );

    expect(env.DATABASE_URL).toBe("postgres://db.internal/verdikt");
  });

  it("strips surrounding whitespace", () => {
    const env = validateCoreEnvironment(
      {
        VERDIKT_DB_PATH: "  /var/lib/verdikt.db\n",
        NODE_ENV: " development ",
        PORT: " 4100 ",
      },
      [],
    );

    expect(env.VERDIKT_DB_PATH).toBe("/var/lib/verdikt.db");
    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(4100);
  });

  it.each(["70000", "-1", "1.5", "abc", "65536"])(
    "rejects the port %s",
    (port) => {
      expect(() => validateCoreEnvironment({ PORT: port }, [])).toThrow(/PORT/);
    },
  );

  it("accepts the top port", () => {
    expect(validateCoreEnvironment({ PORT: "65535" }, []).PORT).toBe(65535);
  });

  it("accepts a known log level and rejects any other", () => {
    expect(validateCoreEnvironment({ LOG_LEVEL: "warn" }, []).LOG_LEVEL).toBe(
      "warn",
    );
    expect(() => validateCoreEnvironment({ LOG_LEVEL: "verbose" }, [])).toThrow(
      /LOG_LEVEL/,
    );
  });

  it("defaults the adapter mode to native and accepts fake", () => {
    expect(validateCoreEnvironment({}, []).VERDIKT_HOST_ADAPTERS).toBe(
      "native",
    );
    expect(
      validateCoreEnvironment({ VERDIKT_HOST_ADAPTERS: "fake" }, [])
        .VERDIKT_HOST_ADAPTERS,
    ).toBe("fake");
    expect(() =>
      validateCoreEnvironment({ VERDIKT_HOST_ADAPTERS: "mock" }, []),
    ).toThrow(/VERDIKT_HOST_ADAPTERS/);
  });

  it("defaults the app version", () => {
    expect(validateCoreEnvironment({}, []).VERDIKT_APP_VERSION).toBe("0.0.0");
    expect(
      validateCoreEnvironment({ VERDIKT_APP_VERSION: "2.4.1" }, [])
        .VERDIKT_APP_VERSION,
    ).toBe("2.4.1");
  });

  it("reads the release channel, dev when none is given", () => {
    expect(validateCoreEnvironment({}, []).VERDIKT_APP_CHANNEL).toBe("dev");
    expect(
      validateCoreEnvironment({ VERDIKT_APP_CHANNEL: "beta" }, [])
        .VERDIKT_APP_CHANNEL,
    ).toBe("beta");
    expect(() =>
      validateCoreEnvironment({ VERDIKT_APP_CHANNEL: "nightly" }, []),
    ).toThrow(/VERDIKT_APP_CHANNEL/);
  });

  it("leaves unknown keys out of the result", () => {
    const env = validateCoreEnvironment(
      { HOME: "/home/ada", EDITOR: "vim" },
      [],
    );

    expect(env).not.toHaveProperty("HOME");
    expect(env).not.toHaveProperty("EDITOR");
  });

  it("reports every invalid variable in one error", () => {
    expect(() =>
      validateCoreEnvironment({ NODE_ENV: "qa", PORT: "abc" }, []),
    ).toThrow(/NODE_ENV[\s\S]*PORT|PORT[\s\S]*NODE_ENV/);
  });

  it("checks required keys only once the values are valid", () => {
    expect(() =>
      validateCoreEnvironment({ NODE_ENV: "qa" }, ["DATABASE_URL"]),
    ).toThrow(/NODE_ENV/);
  });

  it("never reports a required key that has a default", () => {
    expect(() =>
      validateCoreEnvironment({}, [
        "NODE_ENV",
        "PORT",
        "VERDIKT_APP_VERSION",
        "VERDIKT_HOST_ADAPTERS",
      ]),
    ).not.toThrow();
  });

  it("sees a required port given explicitly as present", () => {
    expect(validateCoreEnvironment({ PORT: "9000" }, ["PORT"]).PORT).toBe(9000);
  });
});

describe("validateHostEnvironment", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not stop on a PORT the host never uses", () => {
    expect(validateHostEnvironment({ PORT: "not-a-port" }).PORT).toBe(3000);
  });

  it("ignores an unknown log level and says so", () => {
    const write = vi.spyOn(process.stderr, "write").mockReturnValue(true);

    expect(
      validateHostEnvironment({ LOG_LEVEL: "verbose" }).LOG_LEVEL,
    ).toBeUndefined();
    expect(write).toHaveBeenCalledWith(
      'LOG_LEVEL "verbose" is not a log level, ignoring it\n',
    );
  });

  it("keeps a known log level, without a word", () => {
    const write = vi.spyOn(process.stderr, "write").mockReturnValue(true);

    expect(validateHostEnvironment({ LOG_LEVEL: "debug" }).LOG_LEVEL).toBe(
      "debug",
    );
    expect(
      validateHostEnvironment({ LOG_LEVEL: " " }).LOG_LEVEL,
    ).toBeUndefined();
    expect(write).not.toHaveBeenCalled();
  });

  it("still refuses what the host depends on", () => {
    expect(() =>
      validateHostEnvironment({ VERDIKT_HOST_ADAPTERS: "other" }),
    ).toThrow(/VERDIKT_HOST_ADAPTERS/);
  });
});

describe("validateServerEnvironment", () => {
  const server = {
    DATABASE_URL: "postgres://db.internal/verdikt",
    VERDIKT_PUBLIC_URL: "https://verdikt.northwind.dev",
    VERDIKT_ORGANIZATION_NAME: "Northwind",
  };

  it("accepts what a server needs", () => {
    expect(validateServerEnvironment(server)).toMatchObject(server);
  });

  it("names every key a server needs and lacks", () => {
    expect(() => validateServerEnvironment({})).toThrow(
      /DATABASE_URL, VERDIKT_PUBLIC_URL, VERDIKT_ORGANIZATION_NAME/,
    );
  });

  it("accepts an organisation plugin repository named owner/name", () => {
    expect(
      validateServerEnvironment({
        ...server,
        VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY: "northwind/agent-skills",
      }).VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY,
    ).toBe("northwind/agent-skills");
  });

  it.each([
    "agent-skills",
    "https://github.com/northwind/agent-skills",
    "northwind/agent skills",
    "northwind/agent-skills/extra",
  ])("refuses the organisation plugin repository %s", (repository) => {
    expect(() =>
      validateServerEnvironment({
        ...server,
        VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY: repository,
      }),
    ).toThrow(/VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY/);
  });

  it.each(["ftp://example.com", "https://github.com/", "github.com"])(
    "refuses the organisation plugin origin %s",
    (origin) => {
      expect(() =>
        validateServerEnvironment({
          ...server,
          VERDIKT_ORGANIZATION_PLUGIN_ORIGIN: origin,
        }),
      ).toThrow(/VERDIKT_ORGANIZATION_PLUGIN_ORIGIN/);
    },
  );

  it("keeps only the origin of the public URL", () => {
    expect(
      validateServerEnvironment({
        ...server,
        VERDIKT_PUBLIC_URL: "https://verdikt.northwind.dev/",
      }).VERDIKT_PUBLIC_URL,
    ).toBe("https://verdikt.northwind.dev");
  });

  it.each([
    "verdikt.northwind.dev",
    "ftp://verdikt.northwind.dev",
    "https://verdikt.northwind.dev/team",
    "https://verdikt.northwind.dev/?x=1",
    "https://admin:pw@verdikt.northwind.dev",
  ])("refuses the public URL %s", (url) => {
    expect(() =>
      validateServerEnvironment({ ...server, VERDIKT_PUBLIC_URL: url }),
    ).toThrow(/VERDIKT_PUBLIC_URL/);
  });

  it("refuses a public URL in clear text away from this machine", () => {
    expect(() =>
      validateServerEnvironment({
        ...server,
        VERDIKT_PUBLIC_URL: "http://verdikt.northwind.dev",
      }),
    ).toThrow(/VERDIKT_PUBLIC_URL must use https/);
  });

  it.each([
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ])("accepts %s in clear text", (url) => {
    expect(
      validateServerEnvironment({ ...server, VERDIKT_PUBLIC_URL: url })
        .VERDIKT_PUBLIC_URL,
    ).toBe(url);
  });

  it("lets a test server announce another compatibility", () => {
    expect(
      validateServerEnvironment({
        ...server,
        NODE_ENV: "test",
        VERDIKT_COMPAT_PROTOCOL: "4",
        VERDIKT_COMPAT_MIN_APP_PROTOCOL: "3",
        VERDIKT_COMPAT_MIN_APP_VERSION: "0.4.0",
      }),
    ).toMatchObject({
      VERDIKT_COMPAT_PROTOCOL: 4,
      VERDIKT_COMPAT_MIN_APP_PROTOCOL: 3,
      VERDIKT_COMPAT_MIN_APP_VERSION: "0.4.0",
    });
  });

  it.each([
    "VERDIKT_COMPAT_PROTOCOL",
    "VERDIKT_COMPAT_MIN_APP_PROTOCOL",
    "VERDIKT_COMPAT_MIN_APP_VERSION",
  ])("refuses %s in production", (key) => {
    expect(() => validateServerEnvironment({ ...server, [key]: "2" })).toThrow(
      new RegExp(`${key} only make a test server`),
    );
  });

  it("refuses a protocol that is not a whole number", () => {
    expect(() =>
      validateServerEnvironment({
        ...server,
        NODE_ENV: "test",
        VERDIKT_COMPAT_PROTOCOL: "1.5",
      }),
    ).toThrow(/VERDIKT_COMPAT_PROTOCOL/);
  });

  it("accepts a Google Cloud Storage blob store that names its bucket", () => {
    expect(
      validateServerEnvironment({
        ...server,
        VERDIKT_BLOB_STORE: "gcs",
        VERDIKT_GCS_BUCKET: "northwind-blobs",
      }),
    ).toMatchObject({
      VERDIKT_BLOB_STORE: "gcs",
      VERDIKT_GCS_BUCKET: "northwind-blobs",
    });
  });

  it.each([{}, { VERDIKT_GCS_BUCKET: "  " }])(
    "refuses a Google Cloud Storage blob store with no bucket: %j",
    (bucket) => {
      expect(() =>
        validateServerEnvironment({
          ...server,
          VERDIKT_BLOB_STORE: "gcs",
          ...bucket,
        }),
      ).toThrow(/set VERDIKT_GCS_BUCKET/);
    },
  );

  it.each([{}, { VERDIKT_BLOB_STORE: "disk" }, { VERDIKT_BLOB_STORE: "" }])(
    "refuses a bucket the server would not use: %j",
    (store) => {
      expect(() =>
        validateServerEnvironment({
          ...server,
          ...store,
          VERDIKT_GCS_BUCKET: "northwind-blobs",
        }),
      ).toThrow(/set VERDIKT_BLOB_STORE to gcs/);
    },
  );

  it("leaves the host validation free of server rules", () => {
    expect(() =>
      validateHostEnvironment({
        VERDIKT_COMPAT_PROTOCOL: "2",
        VERDIKT_PUBLIC_URL: "http://verdikt.northwind.dev",
      }),
    ).not.toThrow();
  });
});
