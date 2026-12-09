import { suite } from "../../kit/cases.js";
import { enumToleratesNewValues as rule } from "./enum-tolerates-new-values.js";

const file = "/work/verdikt/packages/server-contract/src/members.contract.ts";
const strict = (factory) =>
  new RegExp(`^\`z\\.${factory}\\(\\)\` refuses any value it does not list`);

suite(rule, {
  accepts: [
    {
      title: "an enum that falls back to its safest value",
      file,
      source:
        'export const s = z.object({ role: z.enum(["owner", "member"]).catch("member") });',
    },
    {
      title: "a bounded string where a reader skips what it does not know",
      file,
      source:
        "export const s = z.object({ table: z.string().min(1).max(64) });",
    },
    {
      title: "a strict enum in a spec of the package",
      file: "/work/verdikt/packages/server-contract/src/members.spec.ts",
      source: 'export const s = z.enum(["owner", "member"]);',
    },
    {
      title: "a strict enum outside the server contract",
      file: "/work/verdikt/packages/sdk/src/system.contract.ts",
      source: 'export const s = z.enum(["light", "dark"]);',
    },
  ],
  rejects: [
    {
      title: "a strict enum in an answer the app reads",
      file,
      source:
        'export const s = z.object({\n  role: z.enum(["owner", "member"]),\n});',
      problems: [{ says: strict("enum"), line: 2, column: 9 }],
    },
    {
      title: "an enum whose fallback comes after another call",
      file,
      source:
        'export const s = z.enum(["a", "b"]).optional().catch(undefined);',
      problems: [{ says: strict("enum") }],
    },
    {
      title: "a native enum",
      file,
      source: "export const s = z.nativeEnum(Role);",
      problems: [{ says: strict("nativeEnum") }],
    },
  ],
});
