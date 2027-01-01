import { cqrs, domainModel, nest } from "./rule-fixtures-back-domain.mts";
import {
  ALIAS,
  lines,
  MODULE,
  NEST_MODULE,
} from "./rule-fixtures-back-kit.mts";
import {
  databaseAccess,
  persistence,
} from "./rule-fixtures-back-persistence.mts";
import {
  arrayMisuses,
  blockingCalls,
  qualityLimits,
  namedAgent,
  strayComment,
  type Sample,
} from "./rule-fixtures-kit.mts";

export type BackPackage = { config: string; scope: string };

const modulesOf = (pkg: BackPackage): string => `${pkg.scope}/modules`;

const homeOf = (pkg: BackPackage): string => `${modulesOf(pkg)}/${MODULE}`;

export function backScaffold(pkg: BackPackage): Sample[] {
  return [
    {
      guards:
        "the fixture module exists, so module-scoped rules apply inside it",
      path: `${homeOf(pkg)}/${MODULE}.module.ts`,
      source: lines(
        NEST_MODULE,
        "",
        "@Module({})",
        "export class CoreLintFixtureCoreModule {}",
      ),
      fires: [],
      silent: [],
    },
    {
      guards:
        "the glossary fixture module owns a database folder, so it is a business module",
      path: `${modulesOf(pkg)}/lint-fixture-glossary/database/lint-fixture-glossary.model.ts`,
      source: lines("export type LintFixtureGlossaryRow = { id: string };"),
      fires: [],
      silent: [],
    },
    {
      guards: "the glossary fixture module defines one term",
      path: `${modulesOf(pkg)}/lint-fixture-glossary/GLOSSARY.md`,
      source: lines(
        "# Lint fixture glossary",
        "",
        "Words of the glossary fixture.",
        "",
        "## Language",
        "",
        "**Verdict**:",
        "The decision a reviewer gives on a session.",
        "_Avoid_: lint fixture ruling",
      ),
      fires: [],
      silent: [],
    },
  ];
}

function moduleCode(home: string): Sample[] {
  const inner = `${home}/lint-fixture`;
  return [
    ...arrayMisuses(inner),
    ...blockingCalls(inner),
    ...qualityLimits(inner),
    strayComment(inner),
    namedAgent(inner),
    {
      guards: "a service starts a process outside the process module",
      path: `${inner}/lint-fixture-spawn.service.ts`,
      source: lines(
        `import { spawn } from "node:child_process";`,
        "",
        "export const lintFixtureSpawn = spawn;",
      ),
      fires: ["verdikt-style/only-process-adapters-spawn"],
      silent: [],
    },
    {
      guards: "a service signals a process outside the process module",
      path: `${inner}/lint-fixture-signal.service.ts`,
      source: lines(
        "export function lintFixtureSignal(pid: number): void {",
        '  process.kill(pid, "SIGTERM");',
        "}",
      ),
      fires: ["verdikt-style/only-process-adapters-signal"],
      silent: [],
    },
    {
      guards: "a service hides a static helper outside the domain",
      path: `${inner}/lint-fixture-static.service.ts`,
      source: lines(
        `import { Injectable } from "@nestjs/common";`,
        "",
        "@Injectable()",
        "export class LintFixtureStaticService {",
        "  public describe(taskId: string): string {",
        "    return LintFixtureStaticService.label(taskId);",
        "  }",
        "",
        "  private static label(taskId: string): string {",
        "    return `task:${taskId}`;",
        "  }",
        "}",
      ),
      fires: ["verdikt-style/no-static-beside-instance-members"],
      silent: [],
    },
  ];
}

function hexagon(home: string, modules: string): Sample[] {
  const adapters = `${home}/adapters/lint-fixture`;
  return [
    {
      guards: "an adapter implements no port, so nothing can swap it",
      path: `${adapters}/lint-fixture.adapter.ts`,
      source: lines("export class LintFixtureAdapter {}"),
      fires: ["verdikt-hexagonal/adapter-implements-its-port"],
      silent: [],
    },
    {
      guards: "a client wraps nothing outside, so its name lies",
      path: `${adapters}/lint-fixture.client.ts`,
      source: lines(
        NEST_MODULE.replace("Module", "Injectable"),
        "",
        "@Injectable()",
        "export class LintFixtureClient {}",
      ),
      fires: ["verdikt-hexagonal/client-wraps-an-outside-dependency"],
      silent: [],
    },
    {
      guards: "a port declares no injection token",
      path: `${adapters}/lint-fixture.port.ts`,
      source: lines(
        "export interface LintFixturePort {",
        "  openWorktree(branch: string): Promise<void>;",
        "}",
      ),
      fires: ["verdikt-hexagonal/port-declares-an-injection-token"],
      silent: [],
    },
    {
      guards: "a service reaches a concrete adapter instead of its port",
      path: `${home}/lint-fixture/lint-fixture.service.ts`,
      source: lines(
        `import { Injectable } from "@nestjs/common";`,
        `import { LintFixtureAdapter } from "${ALIAS}/adapters/lint-fixture/lint-fixture.adapter";`,
        "",
        "@Injectable()",
        "export class LintFixtureService {",
        "  public readonly worktrees = new LintFixtureAdapter();",
        "}",
      ),
      fires: ["verdikt-hexagonal/only-wiring-imports-concrete-adapters"],
      silent: [],
    },
    {
      guards: "a service knows an outside library and reads the clock itself",
      path: `${home}/lint-fixture/lint-fixture-library.service.ts`,
      source: lines(
        `import { stringify } from "yaml";`,
        "",
        "export const lintFixtureStamp = (): string => stringify(new Date());",
      ),
      fires: [
        "verdikt-hexagonal/outside-libraries-stay-in-adapters",
        "verdikt-hexagonal/only-an-adapter-reads-the-clock",
      ],
      silent: [],
    },
    {
      guards: "a service imports a test helper",
      path: `${home}/lint-fixture/lint-fixture-test-helper.service.ts`,
      source: lines(
        `import { startPostgres } from "@repo/core/test-utils/postgres.container";`,
        "",
        "export const lintFixtureDatabase = startPostgres;",
      ),
      fires: ["verdikt-core/imports-only-public-api"],
      silent: [],
    },
    {
      guards: "a port the real adapter beside it implements",
      path: `${home}/adapters/lint-fixture-clock/lint-fixture-clock.port.ts`,
      source: lines(
        `export const LINT_FIXTURE_CLOCK_PORT = Symbol("LINT_FIXTURE_CLOCK_PORT");`,
        "",
        "export interface LintFixtureClockPort {",
        "  now(): Date;",
        "}",
      ),
      silent: ["verdikt-hexagonal/port-declares-an-injection-token"],
      fires: [],
    },
    {
      guards:
        "a real adapter has no fake beside it, so the fake adapter mode breaks silently",
      path: `${home}/adapters/lint-fixture-clock/system-lint-fixture-clock.adapter.ts`,
      source: lines(
        `import type { LintFixtureClockPort } from "${ALIAS}/adapters/lint-fixture-clock/lint-fixture-clock.port";`,
        "",
        "export class SystemLintFixtureClockAdapter implements LintFixtureClockPort {",
        "  public now(): Date {",
        "    return new Date();",
        "  }",
        "}",
      ),
      fires: ["verdikt-hexagonal/real-adapter-has-a-fake"],
      silent: [],
    },
    {
      guards: "a vendor adapter of a capability module is bound to no port",
      path: `${modules}/lint-fixture-port/adapters/lint-fixture-vendor/lint-fixture-vendor.adapter.ts`,
      source: lines("export class LintFixtureVendorAdapter {}"),
      fires: ["verdikt-hexagonal/adapter-implements-its-port"],
      silent: [],
    },
  ];
}

const emptyModuleSource = (className: string): string =>
  lines(NEST_MODULE, "", "@Module({})", `export class ${className} {}`);

function moduleLayout(home: string, modules: string): Sample[] {
  return [
    {
      guards: "a module root holds a folder that is not a known one",
      path: `${home}/lint-fixture-folder/lint-fixture-folder.types.ts`,
      source: lines(`export type LintFixtureFolderKind = "comment";`),
      fires: ["verdikt-layout/module-root-holds-known-folders"],
      silent: [],
    },
    {
      guards: "an adapter folder holds a file with no role suffix",
      path: `${home}/adapters/lint-fixture/lint-fixture-helper.ts`,
      source: lines(`export const lintFixtureWorktreeRoot = "/worktrees";`),
      fires: ["verdikt-layout/folder-file-has-a-known-suffix"],
      silent: [],
    },
    {
      guards: "a repository file squeezes a store word before its suffix",
      path: `${home}/database/lint-fixture-store/lint-fixture-store.bigtable.repository.ts`,
      source: lines("export class LintFixtureStoreBigtableRepository {}"),
      fires: ["verdikt-layout/folder-file-has-a-known-suffix"],
      silent: [],
    },
    {
      guards: "a spec tests a declarative suffix that holds no behaviour",
      path: `${home}/adapters/lint-fixture/lint-fixture.types.spec.ts`,
      source: lines(
        `import { expect, it } from "vitest";`,
        "",
        `it("names the comment kinds", () => {`,
        `  expect(["comment"]).toHaveLength(1);`,
        "});",
      ),
      fires: ["verdikt-layout/folder-spec-has-a-tested-suffix"],
      silent: [],
    },
    {
      guards: "a module root file is not prefixed with the module name",
      path: `${home}/lint-fixture-root.types.ts`,
      source: lines(`export type LintFixtureRootKind = "agent";`),
      fires: ["verdikt-layout/module-root-file-is-module-prefixed"],
      silent: [],
    },
    {
      guards: "a runner folder loads Nest",
      path: `${home}/lint-fixture-runner/lint-fixture-runner.runner.ts`,
      source: lines(
        `import { Injectable } from "@nestjs/common";`,
        "",
        "export const lintFixtureRunner = Injectable;",
      ),
      fires: ["verdikt-layout/runner-folder-stays-outside-nest"],
      silent: [],
    },
    {
      guards: "a module reaches the adapter of another module",
      path: `${home}/services/lint-fixture-boundary/lint-fixture-boundary.service.ts`,
      source: lines(
        `import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";`,
        "",
        "export const lintFixtureLogger = new FakeLoggerAdapter();",
      ),
      fires: ["verdikt-core/imports-only-public-api"],
      silent: [],
    },
    {
      guards: "a module reaches the module of one coding agent",
      path: `${home}/services/lint-fixture-agent/lint-fixture-agent.service.ts`,
      source: lines(
        `import { CodexService } from "@repo/core/modules/codex/codex.service";`,
        "",
        "export const lintFixtureAgent = CodexService;",
      ),
      fires: ["verdikt-core/agent-stays-in-its-folder"],
      silent: [],
    },
    {
      guards: "a service reads the platform itself",
      path: `${home}/services/lint-fixture-platform/lint-fixture-platform.service.ts`,
      source: lines(
        `export const lintFixtureShell = process.platform === "darwin" ? "/bin/zsh" : "/bin/sh";`,
      ),
      fires: ["verdikt-core/reads-the-platform-only-in-config"],
      silent: [],
    },
    {
      guards: "a module places a file beside the database itself",
      path: `${home}/services/lint-fixture-data/lint-fixture-data.service.ts`,
      source: lines(
        `import type { CoreConfigService } from "@repo/core/modules/config/config.service";`,
        "",
        "export function lintFixtureData(config: CoreConfigService): string {",
        "  return config.getSqlitePath();",
        "}",
      ),
      fires: ["verdikt-core/places-data-only-in-config"],
      silent: [],
    },
    {
      guards: "a module reads the types of another module's port",
      path: `${home}/services/lint-fixture-port-type/lint-fixture-port-type.service.ts`,
      source: lines(
        `import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";`,
        "",
        "export type LintFixtureLogger = LoggerPort;",
      ),
      silent: ["verdikt-core/imports-only-public-api"],
      fires: [],
    },
    {
      guards: "a domain file reads the server contract and a port",
      path: `${home}/domain/lint-fixture-outward/lint-fixture-outward.types.ts`,
      source: lines(
        `import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";`,
        `import { CURRENT_PROTOCOL } from "@repo/server-contract/protocol";`,
        "",
        "export type LintFixtureOutward = LoggerPort;",
        "export const LINT_FIXTURE_PROTOCOL = CURRENT_PROTOCOL;",
      ),
      fires: ["verdikt-core/domain-imports-only-domain"],
      silent: [],
    },
    {
      guards: "a domain file reads a lib and another module's event",
      path: `${home}/domain/lint-fixture-inward/lint-fixture-inward.types.ts`,
      source: lines(
        `import type { Visibility } from "@repo/core/libs/visibility/visibility";`,
        `import type { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";`,
        "",
        "export type LintFixtureInward = [Visibility, ServerCheckedEvent];",
      ),
      silent: ["verdikt-core/domain-imports-only-domain"],
      fires: [],
    },
    {
      guards: "a module class lacks the Core prefix",
      path: `${modules}/lint-fixture-module/lint-fixture-module.module.ts`,
      source: emptyModuleSource("LintFixtureModuleModule"),
      fires: ["verdikt-layout/module-class-is-core-prefixed"],
      silent: [],
    },
    {
      guards: "a module owns neither a domain concept nor a capability",
      path: `${modules}/lint-fixture-category/lint-fixture-category.module.ts`,
      source: emptyModuleSource("CoreLintFixtureCategoryModule"),
      fires: ["verdikt-layout/module-has-a-category"],
      silent: [],
    },
    {
      guards: "a capability module has no port named after it",
      path: `${modules}/lint-fixture-port/lint-fixture-port.module.ts`,
      source: emptyModuleSource("CoreLintFixturePortModule"),
      fires: ["verdikt-layout/technical-module-is-named-for-its-port"],
      silent: [],
    },
    {
      guards: "a business module has no glossary",
      path: `${modules}/lint-fixture-glossary/lint-fixture-glossary.module.ts`,
      source: emptyModuleSource("CoreLintFixtureGlossaryModule"),
      fires: ["verdikt-layout/business-module-has-a-glossary"],
      silent: [],
    },
    {
      guards: "an aggregate is named with a word its glossary rules out",
      path: `${modules}/lint-fixture-glossary/domain/lint-fixture-ruling/lint-fixture-ruling.aggregate.ts`,
      source: lines("export class LintFixtureRulingAggregate {}"),
      fires: ["verdikt-ddd/building-block-is-a-glossary-term"],
      silent: [],
    },
  ];
}

function typeChecks(home: string): Sample[] {
  const inner = `${home}/lint-fixture`;
  return [
    {
      guards: "an optional value is forced non-null",
      path: `${inner}/lint-fixture-non-null.ts`,
      source: lines(
        "export function lintFixtureSessionTitle(title?: string): string {",
        "  return title!;",
        "}",
      ),
      fires: ["typescript/no-non-null-assertion"],
      silent: [],
    },
    {
      guards: "a boolean is compared to a boolean literal",
      path: `${inner}/lint-fixture-boolean-compare.ts`,
      source: lines(
        "export function lintFixtureWorktreeState(merged: boolean): string {",
        `  return merged === true ? "merged" : "open";`,
        "}",
      ),
      fires: ["typescript/no-unnecessary-boolean-literal-compare"],
      silent: [],
    },
    {
      guards: "a value is asserted to the type it already has",
      path: `${inner}/lint-fixture-type-assertion.ts`,
      source: lines(
        "export function lintFixtureBranchLength(branch: string): number {",
        "  return (branch as string).length;",
        "}",
      ),
      fires: ["typescript/no-unnecessary-type-assertion"],
      silent: [],
    },
  ];
}

export function backSamples(pkg: BackPackage): Sample[] {
  const home = homeOf(pkg);
  const modules = modulesOf(pkg);
  return [
    ...moduleCode(home),
    ...hexagon(home, modules),
    ...persistence(home),
    ...databaseAccess(home),
    ...nest(home),
    ...domainModel(home),
    ...moduleLayout(home, modules),
    ...typeChecks(home),
    ...cqrs(home),
  ];
}
