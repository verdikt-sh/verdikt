import type { Sample } from "./rule-fixtures-kit.mts";

export type ServerPackage = { config: string; scope: string };

const lines = (...parts: string[]): string => `${parts.join("\n")}\n`;

const COMMON = `import { Controller, Get, Post } from "@nestjs/common";`;
const CQRS = `import { QueryBus } from "@nestjs/cqrs";`;
const ROUTES = `import { routes } from "~/app.routes";`;
const LOGGING_SERVICE = `import { LoggingService } from "@repo/core/modules/logging/logging.service";`;

export function serverSamples(pkg: ServerPackage): Sample[] {
  const home = `${pkg.scope}/lint-fixture`;
  return [
    {
      guards: "a routes file computes a path and exports something else",
      path: `${home}/lint-fixture.routes.ts`,
      source: lines(
        `const prefix = "lint-fixture";`,
        "",
        "export const routes = {",
        "  sessions: `${prefix}/sessions`,",
        "} as const;",
      ),
      fires: ["verdikt-server/routes-file-is-a-literal-object"],
      silent: [],
    },
    {
      guards:
        "a query controller declares two routes, names one off execute, injects a service and hardcodes a path",
      path: `${home}/queries/lint-fixture-sessions.controller.ts`,
      source: lines(
        COMMON,
        CQRS,
        LOGGING_SERVICE,
        ROUTES,
        "",
        `@Controller("sessions")`,
        "export class LintFixtureSessionsController {",
        "  public constructor(",
        "    private readonly queryBus: QueryBus,",
        "    private readonly logger: LoggingService,",
        "  ) {}",
        "",
        "  @Get(routes.health)",
        "  public execute(): string {",
        `    return "sessions";`,
        "  }",
        "",
        `  @Post("sessions")`,
        "  public create(): string {",
        `    return "created";`,
        "  }",
        "}",
      ),
      fires: [
        "verdikt-server/controller-declares-one-execute-route",
        "verdikt-server/controller-injects-only-buses",
        "verdikt-server/route-paths-come-from-routes",
      ],
      silent: [],
    },
    {
      guards: "a command controller with one execute route reading routes",
      path: `${home}/commands/lint-fixture-start.controller.ts`,
      source: lines(
        `import { Controller, Post } from "@nestjs/common";`,
        `import { CommandBus } from "@nestjs/cqrs";`,
        ROUTES,
        "",
        "@Controller()",
        "export class LintFixtureStartController {",
        "  public constructor(private readonly commandBus: CommandBus) {}",
        "",
        "  @Post(routes.health)",
        "  public execute(): string {",
        `    return "started";`,
        "  }",
        "}",
      ),
      silent: [
        "verdikt-server/controller-declares-one-execute-route",
        "verdikt-server/controller-injects-only-buses",
        "verdikt-server/route-paths-come-from-routes",
      ],
      fires: [],
    },
    {
      guards:
        "a server file reaches into the core domain, the desktop and a real adapter",
      path: `${home}/lint-fixture-imports.ts`,
      source: lines(
        `import { HEALTH_STATUS } from "@repo/core/modules/health/domain/health-report/health-report.vo";`,
        `import { PinoLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/pino-logger.adapter";`,
        `import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";`,
        "",
        "export const lintFixtureWiring = [HEALTH_STATUS, PinoLoggerAdapter, sqliteMigrations];",
      ),
      fires: [
        "verdikt-server/imports-stay-in-bounds",
        "verdikt-core/imports-only-public-api",
      ],
      silent: [],
    },
    {
      guards:
        "a spec of the server takes a fake adapter from the core test harness",
      path: `${home}/lint-fixture-fake.spec.ts`,
      source: lines(
        `import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";`,
        "",
        "export const lintFixtureLogger = new FakeLoggerAdapter();",
      ),
      silent: [
        "verdikt-server/imports-stay-in-bounds",
        "verdikt-core/imports-only-public-api",
      ],
      fires: [],
    },
    {
      guards: "a server file builds and starts its own Nest application",
      path: `${home}/lint-fixture-boot.ts`,
      source: lines(
        `import { NestFactory } from "@nestjs/core";`,
        "",
        `import { AppModule } from "~/app.module";`,
        "",
        "export async function lintFixtureBoot(): Promise<void> {",
        "  const app = await NestFactory.create(AppModule);",
        "  await app.listen(0);",
        "}",
      ),
      fires: [
        "eslint/no-restricted-imports",
        "eslint/no-restricted-properties",
      ],
      silent: [],
    },
    {
      guards: "a spec of the server may build and start an application",
      path: `${home}/lint-fixture-boot.spec.ts`,
      source: lines(
        `import { NestFactory } from "@nestjs/core";`,
        "",
        `import { AppModule } from "~/app.module";`,
        "",
        "export async function lintFixtureBoot(): Promise<void> {",
        "  const app = await NestFactory.create(AppModule);",
        "  await app.listen(0);",
        "}",
      ),
      silent: [
        "eslint/no-restricted-imports",
        "eslint/no-restricted-properties",
      ],
      fires: [],
    },
    {
      guards:
        "a server file outside the adapters of src/auth reaches into Better Auth",
      path: `${home}/lint-fixture-sign-in.ts`,
      source: lines(
        `import { betterAuth } from "better-auth";`,
        "",
        "export const lintFixtureAuth = betterAuth;",
      ),
      fires: ["eslint/no-restricted-imports"],
      silent: [],
    },
    {
      guards: "the adapters of src/auth are where Better Auth is imported",
      path: `${pkg.scope}/auth/adapters/lint-fixture/lint-fixture-sign-in.ts`,
      source: lines(
        `import { betterAuth } from "better-auth";`,
        "",
        "export const lintFixtureAuth = betterAuth;",
      ),
      silent: ["eslint/no-restricted-imports"],
      fires: [],
    },
    {
      guards: "a server module depends on the HTTP body shape",
      path: `${home}/lint-fixture-start.module.ts`,
      source: lines(
        `import type { LintFixtureStartRequestDto } from "~/lint-fixture/commands/lint-fixture-start.request.dto";`,
        "",
        "export type LintFixtureStartInput = LintFixtureStartRequestDto;",
      ),
      fires: ["verdikt-nest/request-dto-stays-at-the-http-edge"],
      silent: [],
    },
    {
      guards: "a server service writes a table outside its repository",
      path: `${home}/lint-fixture-write.service.ts`,
      source: lines(
        `import type { Kysely } from "kysely";`,
        "",
        "export async function lintFixtureForget(db: Kysely<Record<string, { id: string }>>): Promise<void> {",
        `  await db.deleteFrom("lint_fixture").execute();`,
        "}",
      ),
      fires: [
        "verdikt-server/write-only-in-repository",
        "verdikt-server/database-stays-behind-ports",
      ],
      silent: [],
    },
    {
      guards: "a server repository writes its own table",
      path: `${home}/database/lint-fixture-write.repository.ts`,
      source: lines(
        `import type { Kysely } from "kysely";`,
        "",
        "export async function lintFixtureForget(db: Kysely<Record<string, { id: string }>>): Promise<void> {",
        `  await db.deleteFrom("lint_fixture").execute();`,
        "}",
      ),
      silent: [
        "verdikt-server/write-only-in-repository",
        "verdikt-server/database-stays-behind-ports",
      ],
      fires: [],
    },
    {
      guards:
        "a server repository implements no port and writes a JSON column by hand",
      path: `${home}/database/lint-fixture-bare.repository.ts`,
      source: lines(
        "export class LintFixtureBareRepository {",
        "  public readonly row = { settings: JSON.stringify({ kept: true }) };",
        "}",
      ),
      fires: [
        "verdikt-persistence/repository-implements-port",
        "verdikt-persistence/no-raw-json-in-persistence",
      ],
      silent: [],
    },
    {
      guards: "a server port hands over a transaction",
      path: `${home}/database/lint-fixture-leak.repository.port.ts`,
      source: lines(
        `import type { Transaction } from "kysely";`,
        "",
        "export interface LintFixtureLeakRepositoryPort {",
        "  forget(trx: Transaction<Record<string, { id: string }>>): Promise<void>;",
        "}",
      ),
      fires: [
        "verdikt-persistence/port-hides-the-database",
        "verdikt-server/database-stays-behind-ports",
      ],
      silent: [],
    },
    {
      guards:
        "a server handler opens a transaction and writes two repositories",
      path: `${home}/commands/lint-fixture-both/lint-fixture-both.command-handler.ts`,
      source: lines(
        "interface LintFixtureRepositoryPort {",
        "  save(): Promise<void>;",
        "  transaction(): Promise<void>;",
        "}",
        "",
        "export class LintFixtureBothCommandHandler {",
        "  public constructor(",
        "    private readonly first: LintFixtureRepositoryPort,",
        "    private readonly second: LintFixtureRepositoryPort,",
        "  ) {}",
        "",
        "  public async execute(): Promise<void> {",
        "    await this.first.transaction();",
        "    await this.second.save();",
        "  }",
        "}",
      ),
      fires: [
        "verdikt-persistence/transaction-only-in-repository",
        "verdikt-persistence/handler-writes-one-repository",
      ],
      silent: [],
    },
  ];
}
