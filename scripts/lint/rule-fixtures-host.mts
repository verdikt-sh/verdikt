import type { Sample } from "./rule-fixtures-kit.mts";

export type HostPackage = { config: string; scope: string };

const lines = (...parts: string[]): string => `${parts.join("\n")}\n`;

const ROUTER_HEAD = [
  `import { implement } from "@orpc/server";`,
  `import type { SystemService } from "@repo/core/modules/system/system.service";`,
  `import { hostContract } from "@repo/sdk";`,
  "",
];

export function hostSamples(pkg: HostPackage): Sample[] {
  const src = pkg.scope;
  return [
    {
      guards: "a file the root of the host has no slot for",
      path: `${src}/lint-fixture-helpers.ts`,
      source: lines(`export const lintFixtureHostLabel = "host";`),
      fires: ["verdikt-host/src-holds-only-known-files"],
      silent: [],
    },
    {
      guards: "a file with no slot among the commands",
      path: `${src}/command/lint-fixture/lint-fixture-helpers.ts`,
      source: lines(`export const lintFixtureHostLabel = "host";`),
      fires: ["verdikt-host/src-holds-only-known-files"],
      silent: [],
    },
    {
      guards: "a folder the host does not have",
      path: `${src}/lint-fixture/lint-fixture.router.ts`,
      source: lines(`export const lintFixtureHostLabel = "host";`),
      fires: ["verdikt-host/src-holds-only-known-files"],
      silent: [],
    },
    {
      guards: "a spec at the root of the host",
      path: `${src}/lint-fixture-boot.spec.ts`,
      source: lines(
        `import { HOST_READY } from "@repo/host/host-protocol";`,
        "",
        "export const lintFixtureReady = HOST_READY;",
      ),
      silent: ["verdikt-host/src-holds-only-known-files"],
      fires: [],
    },
    {
      guards:
        "a router handler holds logic and the rpc layer reaches the database",
      path: `${src}/rpc/lint-fixture.router.ts`,
      source: lines(
        ...ROUTER_HEAD,
        `import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";`,
        "",
        "export function lintFixtureRouter(system: SystemService): unknown {",
        "  const os = implement(hostContract);",
        "  return os.router({",
        "    system: {",
        "      info: os.system.info.handler(() => {",
        "        const info = system.info();",
        "        return { ...info, migrations: sqliteMigrations.length };",
        "      }),",
        "    },",
        "  });",
        "}",
      ),
      fires: [
        "verdikt-host/router-handler-only-delegates",
        "verdikt-host/imports-stay-in-bounds",
      ],
      silent: [],
    },
    {
      guards: "a host file imports a core adapter, private to its module",
      path: `${src}/transport/lint-fixture-channel.ts`,
      source: lines(
        `import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";`,
        "",
        "export const lintFixtureDialect = new InMemoryDatabaseDialectAdapter();",
      ),
      fires: ["verdikt-core/imports-only-public-api"],
      silent: [],
    },
    {
      guards: "the host reaches the module of one coding agent",
      path: `${src}/transport/lint-fixture-agent-channel.ts`,
      source: lines(
        `import { CodexService } from "@repo/core/modules/codex/codex.service";`,
        "",
        "export const lintFixtureAgent = CodexService;",
      ),
      fires: ["verdikt-core/agent-stays-in-its-folder"],
      silent: [],
    },
    {
      guards: "the host starts the runner a core module exposes",
      path: `${src}/transport/lint-fixture-runner-channel.ts`,
      source: lines(
        `import { runWatchdog } from "@repo/core/modules/process/watchdog/watchdog.runner";`,
        "",
        "export const lintFixtureRunner = runWatchdog;",
      ),
      silent: [
        "verdikt-core/imports-only-public-api",
        "verdikt-host/imports-stay-in-bounds",
      ],
      fires: [],
    },
    {
      guards: "a host file imports a core library beyond the exceptions",
      path: `${src}/transport/lint-fixture-entity-channel.ts`,
      source: lines(
        `import type { Entity } from "@repo/core/libs/ddd/entity.base";`,
        "",
        "export type LintFixtureEntity = Entity<{ id: string }>;",
      ),
      fires: ["verdikt-host/imports-stay-in-bounds"],
      silent: [],
    },
    {
      guards: "the host imports Electron",
      path: `${src}/transport/lint-fixture-electron-channel.ts`,
      source: lines(
        `import { app } from "electron";`,
        "",
        "export const lintFixtureAppName = app.getName();",
      ),
      fires: ["verdikt-host/imports-stay-in-bounds"],
      silent: [],
    },
    {
      guards: "the host uses a Nest guard",
      path: `${src}/rpc/lint-fixture-guard.server.ts`,
      source: lines(
        `import { UseGuards } from "@nestjs/common";`,
        "",
        "export const lintFixtureGuard = UseGuards;",
      ),
      fires: ["verdikt-host/imports-stay-in-bounds"],
      silent: [],
    },
    {
      guards:
        "a host file reaches the parent, handles a signal, exits and boots Nest that aborts",
      path: `${src}/rpc/lint-fixture-process.server.ts`,
      source: lines(
        `import { NestFactory } from "@nestjs/core";`,
        `import { HostModule } from "@repo/host/host.module";`,
        "",
        "export async function lintFixtureBoot(): Promise<void> {",
        "  const app = await NestFactory.createApplicationContext(",
        "    HostModule.forRoot({ env: null }),",
        "  );",
        "  app.enableShutdownHooks();",
        `  process.once("SIGTERM", () => process.exit(0));`,
        "  process.send?.({ pid: process.pid });",
        "  process.exit(1);",
        "}",
      ),
      fires: [
        "verdikt-host/application-context-never-aborts",
        "eslint/no-restricted-properties",
        "verdikt-host/only-main-handles-process-signals",
        "verdikt-host/only-parent-channel-reaches-the-parent",
        "unicorn/no-process-exit",
      ],
      silent: [],
    },
    {
      guards:
        "a spec of the host may fork its lifecycle and boot a context that aborts",
      path: `${src}/lint-fixture-lifecycle.spec.ts`,
      source: lines(
        `import { NestFactory } from "@nestjs/core";`,
        `import { HostModule } from "@repo/host/host.module";`,
        "",
        "export async function lintFixtureBoot(): Promise<void> {",
        "  await NestFactory.createApplicationContext(HostModule.forRoot({ env: null }));",
        `  process.once("SIGTERM", () => process.exit(0));`,
        "  process.send?.({ pid: process.pid });",
        "  process.exit(1);",
        "}",
      ),
      silent: [
        "verdikt-host/application-context-never-aborts",
        "verdikt-host/only-main-handles-process-signals",
        "verdikt-host/only-parent-channel-reaches-the-parent",
        "unicorn/no-process-exit",
      ],
      fires: [],
    },
    {
      guards:
        "a router handler returns the bus result unmapped and turns off output validation",
      path: `${src}/rpc/lint-fixture-unmapped.router.ts`,
      source: lines(
        `import { implement } from "@orpc/server";`,
        `import { GetHostInfoQuery } from "@repo/core/modules/system/queries/get-host-info/get-host-info.query";`,
        `import { hostContract } from "@repo/sdk";`,
        "",
        "const os = implement(hostContract, { disableOutputValidation: true });",
        "",
        "export const lintFixtureRouter = os.router({",
        "  system: {",
        "    info: os.system.info.handler(({ context }) =>",
        "      context.queryBus.execute(new GetHostInfoQuery()),",
        "    ),",
        "  },",
        "});",
      ),
      fires: [
        "verdikt-host/router-handler-only-delegates",
        "verdikt-host/router-handler-maps-response",
      ],
      silent: [],
    },
    {
      guards: "a mapper spreads the core result into the response",
      path: `${src}/rpc/mappers/lint-fixture.mapper.ts`,
      source: lines(
        `import type { GetHostInfoResponseDto } from "@repo/core/modules/system/queries/get-host-info/get-host-info.response.dto";`,
        `import type { HostInfo } from "@repo/sdk";`,
        "",
        "export function toLintFixtureInfo(info: GetHostInfoResponseDto): HostInfo {",
        "  return { ...info };",
        "}",
      ),
      fires: ["verdikt-host/rpc-mapper-returns-literal"],
      silent: [],
    },
  ];
}
