import { z } from "zod";

const LOG_LEVEL_VALUES = [
  "trace",
  "debug",
  "info",
  "warn",
  "error",
  "fatal",
] as const;

const RELEASE_CHANNELS = ["stable", "beta", "test", "dev"] as const;

const BLOB_STORE_KINDS = ["disk", "gcs"] as const;

const HOST_PLATFORMS = ["darwin", "linux"] as const;

function blankToAbsent(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function variable<T extends z.ZodType>(schema: T) {
  return z.preprocess(blankToAbsent, schema);
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

const SERVER_REQUIRED_KEYS = [
  "DATABASE_URL",
  "VERDIKT_PUBLIC_URL",
  "VERDIKT_ORGANIZATION_NAME",
] as const;

const COMPATIBILITY_OVERRIDE_KEYS = [
  "VERDIKT_COMPAT_PROTOCOL",
  "VERDIKT_COMPAT_MIN_APP_PROTOCOL",
  "VERDIKT_COMPAT_MIN_APP_VERSION",
] as const;

function isOriginUrl(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }
  const url = new URL(value);
  return (
    (url.protocol === "https:" || url.protocol === "http:") &&
    url.username === "" &&
    url.password === "" &&
    url.pathname === "/" &&
    url.search === "" &&
    url.hash === ""
  );
}

const publicUrlSchema = z
  .string()
  .refine(isOriginUrl, {
    message:
      "must be an http(s) URL with no path, query or credentials, such as https://verdikt.example.com",
  })
  .transform((value) => new URL(value).origin);

const coreEnvironmentSchema = z.object({
  NODE_ENV: variable(
    z.enum(["development", "production", "test"]).default("production"),
  ),
  LOG_LEVEL: variable(z.enum(LOG_LEVEL_VALUES).optional()),
  PORT: variable(z.coerce.number().int().min(0).max(65_535).default(3000)),
  DATABASE_URL: variable(z.string().optional()),
  TRUSTED_PROXIES: variable(z.string().optional()),
  VERDIKT_APP_VERSION: variable(z.string().default("0.0.0")),
  VERDIKT_APP_CHANNEL: variable(z.enum(RELEASE_CHANNELS).default("dev")),
  VERDIKT_DB_PATH: variable(z.string().optional()),
  VERDIKT_LOGS_DIR: variable(z.string().startsWith("/").optional()),
  XDG_CONFIG_HOME: variable(z.string().startsWith("/").optional()),
  VERDIKT_HOST_ADAPTERS: variable(z.enum(["native", "fake"]).default("native")),
  VERDIKT_HOST_START: variable(z.enum(["app", "restart"]).default("app")),
  VERDIKT_SHELL_ENV: variable(z.enum(["read", "skip"]).default("skip")),
  VERDIKT_FAKE_TEAM: variable(z.coerce.number().int().min(0).optional()),
  VERDIKT_FIRST_LAUNCH: variable(z.enum(["ask", "skip"]).default("ask")),
  VERDIKT_OPEN_BIN: variable(z.string().startsWith("/").optional()),
  VERDIKT_AGENT_COMMAND_EXECUTABLE: variable(
    z.string().startsWith("/").optional(),
  ),
  VERDIKT_PUBLIC_URL: variable(publicUrlSchema.optional()),
  VERDIKT_ORGANIZATION_NAME: variable(z.string().optional()),
  VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY: variable(
    z
      .string()
      .regex(/^[\w.-]+\/[\w.-]+$/, {
        message: "must name a GitHub repository as owner/name",
      })
      .optional(),
  ),
  VERDIKT_ORGANIZATION_PLUGIN_ORIGIN: variable(
    z
      .string()
      .regex(/^(?:https|file):\/\/\S*[^/\s]$/u, {
        message: "must be an https:// or file:// origin with no trailing slash",
      })
      .default("https://github.com"),
  ),
  VERDIKT_BLOB_STORE: variable(z.enum(BLOB_STORE_KINDS).default("disk")),
  VERDIKT_GCS_BUCKET: variable(z.string().optional()),
  VERDIKT_BLOB_DIR: variable(
    z.string().startsWith("/").default("/var/lib/verdikt/blobs"),
  ),
  VERDIKT_CONVERSATIONS_MAX_GB: variable(z.coerce.number().min(0).default(20)),
  VERDIKT_DISK_ALERT: variable(z.enum(["on", "off"]).default("on")),
  VERDIKT_COMPAT_PROTOCOL: variable(z.coerce.number().int().min(0).optional()),
  VERDIKT_COMPAT_MIN_APP_PROTOCOL: variable(
    z.coerce.number().int().min(0).optional(),
  ),
  VERDIKT_COMPAT_MIN_APP_VERSION: variable(z.string().optional()),
});

export type CoreEnvironmentVariables = z.output<typeof coreEnvironmentSchema>;

export type CoreEnvironmentKey = keyof CoreEnvironmentVariables;

export type LogLevel = (typeof LOG_LEVEL_VALUES)[number];

export type ReleaseChannel = (typeof RELEASE_CHANNELS)[number];

export type BlobStoreKind = (typeof BLOB_STORE_KINDS)[number];

export type HostPlatform = (typeof HOST_PLATFORMS)[number];

export const DEFAULT_OPEN_BINS: Record<HostPlatform, string> = {
  darwin: "/usr/bin/open",
  linux: "/usr/bin/xdg-open",
};

export interface CompatibilityOverride {
  protocol: number | null;
  minAppProtocol: number | null;
  minAppVersion: string | null;
}

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `  ${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("\n");
}

export function hostPlatformOf(platform: string): HostPlatform {
  const known = HOST_PLATFORMS.find((candidate) => candidate === platform);
  if (known === undefined) {
    throw new Error(
      `The host runs on ${HOST_PLATFORMS.join(" and ")} only, not on ${platform}.`,
    );
  }
  return known;
}

export function isLogLevel(value: unknown): value is LogLevel {
  return z.enum(LOG_LEVEL_VALUES).safeParse(value).success;
}

export function validateCoreEnvironment(
  config: Record<string, unknown>,
  requiredKeys: CoreEnvironmentKey[],
): CoreEnvironmentVariables {
  const parsed = coreEnvironmentSchema.safeParse(config);
  if (!parsed.success) {
    throw new Error(
      `The environment is invalid:\n${describeIssues(parsed.error)}`,
    );
  }

  const missing = requiredKeys.filter((key) => parsed.data[key] === undefined);
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}`,
    );
  }

  return parsed.data;
}

export function validateHostEnvironment(
  config: Record<string, unknown>,
): CoreEnvironmentVariables {
  const { PORT: _unused, LOG_LEVEL: rawLevel, ...kept } = config;
  const level = blankToAbsent(rawLevel);
  if (level !== undefined && !isLogLevel(level)) {
    process.stderr.write(
      `LOG_LEVEL ${JSON.stringify(level)} is not a log level, ignoring it\n`,
    );
    return validateCoreEnvironment(kept, []);
  }
  return validateCoreEnvironment({ ...kept, LOG_LEVEL: level }, []);
}

export function validateServerEnvironment(
  config: Record<string, unknown>,
): CoreEnvironmentVariables {
  const environment = validateCoreEnvironment(config, [
    ...SERVER_REQUIRED_KEYS,
  ]);
  const publicUrl = new URL(environment.VERDIKT_PUBLIC_URL ?? "");
  if (
    publicUrl.protocol !== "https:" &&
    !LOCAL_HOSTNAMES.has(publicUrl.hostname)
  ) {
    throw new Error(
      `VERDIKT_PUBLIC_URL must use https unless it points at localhost, 127.0.0.1 or [::1]: ${publicUrl.origin} would send passwords and session tokens in clear text.`,
    );
  }
  const overrides = COMPATIBILITY_OVERRIDE_KEYS.filter(
    (key) => environment[key] !== undefined,
  );
  if (environment.NODE_ENV === "production" && overrides.length > 0) {
    throw new Error(
      `${overrides.join(", ")} only make a test server announce another compatibility, and a production server must announce its own: unset them, or set NODE_ENV to test or development.`,
    );
  }
  const usesBucket = environment.VERDIKT_BLOB_STORE === "gcs";
  const namesBucket = environment.VERDIKT_GCS_BUCKET !== undefined;
  if (usesBucket && !namesBucket) {
    throw new Error(
      "VERDIKT_BLOB_STORE is gcs, which keeps blobs in a Google Cloud Storage bucket: set VERDIKT_GCS_BUCKET to the name of the bucket.",
    );
  }
  if (namesBucket && !usesBucket) {
    throw new Error(
      "VERDIKT_GCS_BUCKET names a bucket the server would not use, since it keeps blobs on disk: set VERDIKT_BLOB_STORE to gcs, or unset VERDIKT_GCS_BUCKET.",
    );
  }
  return environment;
}
