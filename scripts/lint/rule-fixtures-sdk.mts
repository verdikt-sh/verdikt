import type { Sample } from "./rule-fixtures-kit.mts";

export type SdkPackage = { config: string; scope: string };

const IMPORTS = `import { oc } from "@orpc/contract";\nimport { z } from "zod";\n`;

const lines = (...parts: string[]): string => `${parts.join("\n")}\n`;

const contract = (body: string): string => `${IMPORTS}\n${body}`;

export function sdkSamples(pkg: SdkPackage): Sample[] {
  const src = pkg.scope;
  return [
    {
      guards: "the sdk reaches into a backend package",
      path: `${src}/lint-fixture-import.contract.ts`,
      source: lines(
        `import type { SystemService } from "@repo/core/modules/system/system.service";`,
        "",
        "export type LintFixtureImport = SystemService;",
      ),
      fires: ["eslint/no-restricted-imports"],
      silent: [],
    },
    {
      guards: "a helper hides in a subfolder of the sdk",
      path: `${src}/lint-fixture/lint-fixture-helpers.ts`,
      source: lines(`export const lintFixtureHostLabel = "host";`),
      fires: ["verdikt-sdk/src-holds-only-known-files"],
      silent: [],
    },
    {
      guards: "a file the sdk has no slot for",
      path: `${src}/lint-fixture-helpers.ts`,
      source: lines(`export const lintFixtureHostLabel = "host";`),
      fires: ["verdikt-sdk/src-holds-only-known-files"],
      silent: [],
    },
    {
      guards:
        "a contract computes a value, names no core module and is mounted nowhere",
      path: `${src}/lint-fixture-ghost.contract.ts`,
      source: contract(
        lines(
          "export function lintFixtureGhostLabel(): string {",
          `  return "ghost";`,
          "}",
          "",
          "export const lintFixtureGhostContract = {",
          "  info: oc.output(z.string()),",
          "};",
        ),
      ),
      fires: [
        "verdikt-sdk/contract-holds-only-declarations",
        "verdikt-sdk/contract-names-a-core-module",
        "verdikt-sdk/contract-is-mounted-in-host-contract",
      ],
      silent: [],
    },
    {
      guards:
        "a procedure without output, under a reserved key, with an OpenAPI route",
      path: `${src}/lint-fixture-procedure.contract.ts`,
      source: contract(
        lines(
          "export const lintFixtureProcedureContract = {",
          "  then: oc.output(z.string()),",
          `  rename: oc.route({ method: "POST" }).input(z.string()),`,
          "};",
        ),
      ),
      fires: [
        "verdikt-sdk/procedure-declares-an-output",
        "verdikt-sdk/no-reserved-contract-key",
        "eslint/no-restricted-properties",
      ],
      silent: [],
    },
    {
      guards: "an sdk type writes a missing value as an optional field",
      path: `${src}/lint-fixture-session.contract.ts`,
      source: lines("export type LintFixtureSession = { endedAt?: string };"),
      fires: ["verdikt-style/absence-is-null"],
      silent: [],
    },
    {
      guards: "a spec of the sdk may force a value non-null",
      path: `${src}/lint-fixture-bridge.spec.ts`,
      source: lines(
        "export function lintFixturePort(ports: MessagePort[]): MessagePort {",
        "  return ports[0]!;",
        "}",
      ),
      silent: ["typescript/no-non-null-assertion"],
      fires: [],
    },
    {
      guards: "sdk source forces a value non-null",
      path: `${src}/lint-fixture-bridge.contract.ts`,
      source: lines(
        "export function lintFixturePort(ports: MessagePort[]): MessagePort {",
        "  return ports[0]!;",
        "}",
      ),
      fires: ["typescript/no-non-null-assertion"],
      silent: [],
    },
    {
      guards: "a card asks without saying what for, as a part of no command",
      path: `${src}/lint-fixture-card.commands.ts`,
      source: lines(
        "export const lintFixtureCardCommands = {",
        '  list: { partOf: "lint fixture", effect: "ask" },',
        "};",
      ),
      fires: ["verdikt-sdk/procedure-has-a-command"],
      silent: ["verdikt-sdk/src-holds-only-known-files"],
    },
    {
      guards: "a contract output is a loose object with an optional field",
      path: `${src}/lint-fixture-loose.contract.ts`,
      source: contract(
        lines(
          "export const lintFixtureLooseContract = {",
          "  info: oc.output(z.object({ bootMs: z.number().optional() })),",
          "};",
        ),
      ),
      fires: ["verdikt-sdk/contract-output-fields-required"],
      silent: [],
    },
  ];
}
