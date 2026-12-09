import type { Sample } from "./rule-fixtures-kit.mts";

export type ServerContractPackage = { config: string; scope: string };

const lines = (...parts: string[]): string => `${parts.join("\n")}\n`;

const IMPORTS = lines(
  `import { z } from "zod";`,
  "",
  `import { serverProcedure } from "./access.js";`,
);

export function serverContractSamples(pkg: ServerContractPackage): Sample[] {
  const src = pkg.scope;
  return [
    {
      guards: "the server contract reaches into a backend package",
      path: `${src}/lint-fixture-import.contract.ts`,
      source: lines(
        `import type { CoreConfigService } from "@repo/core/modules/config/config.service";`,
        "",
        "export type LintFixtureImport = CoreConfigService;",
      ),
      fires: ["eslint/no-restricted-imports"],
      silent: [],
    },
    {
      guards:
        "a server schema is strict, transformed and refined, so the OpenAPI document cannot show it",
      path: `${src}/lint-fixture-schema.contract.ts`,
      source: lines(
        `import { z } from "zod";`,
        "",
        "export const lintFixtureSchema = z.strictObject({",
        "  name: z.string().transform((value) => value.trim()),",
        `  email: z.string().refine((value) => value.includes("@")),`,
        "});",
      ),
      fires: ["verdikt-server-contract/schema-stays-describable"],
      silent: [],
    },
    {
      guards: "a server schema lists an enum an older peer cannot read past",
      path: `${src}/lint-fixture-enum.contract.ts`,
      source: lines(
        `import { z } from "zod";`,
        "",
        `export const lintFixtureRole = z.enum(["owner", "member"]);`,
      ),
      fires: ["verdikt-server-contract/enum-tolerates-new-values"],
      silent: [],
    },
    {
      guards: "a server schema falls back to its safest value",
      path: `${src}/lint-fixture-caught.contract.ts`,
      source: lines(
        `import { z } from "zod";`,
        "",
        `export const lintFixtureRole = z.enum(["owner", "member"]).catch("member");`,
      ),
      silent: ["verdikt-server-contract/enum-tolerates-new-values"],
      fires: [],
    },
    {
      guards: "a server procedure declares neither a route nor an output",
      path: `${src}/lint-fixture-procedure.contract.ts`,
      source: lines(
        IMPORTS,
        "export const lintFixtureProcedureContract = {",
        `  list: serverProcedure.meta({ access: "member" }).input(z.object({})),`,
        "};",
      ),
      fires: ["verdikt-server-contract/procedure-declares-route-and-output"],
      silent: [],
    },
    {
      guards:
        "a server contract type writes a missing value as an optional field",
      path: `${src}/lint-fixture-member.contract.ts`,
      source: lines("export type LintFixtureMember = { email?: string };"),
      fires: ["verdikt-style/absence-is-null"],
      silent: [],
    },
  ];
}
