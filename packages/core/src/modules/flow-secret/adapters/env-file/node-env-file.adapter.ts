import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import type {
  EnvFilePort,
  EnvFileRead,
} from "@repo/core/modules/flow-secret/adapters/env-file/env-file.port";

const ENV_FILE = ".env";
const BYTE_ORDER_MARK = /^\uFEFF/u;
const ASSIGNMENT =
  /^[ \t]*(?:export[ \t]+)?(?<name>[\w.-]+)[ \t]*=[ \t]*(?:"(?<double>(?:\\[\s\S]|[^"\\])*)"|'(?<single>[^']*)'|`(?<back>[^`]*)`|(?<bare>[^\r\n#]*))/gmu;
const ESCAPED = /\\([nr"\\])/gu;
const LINE_ENDS: Readonly<Record<string, string>> = { n: "\n", r: "\r" };

function unescaped(text: string): string {
  return text.replaceAll(
    ESCAPED,
    (_whole, letter: string) => LINE_ENDS[letter] ?? letter,
  );
}

function valuesIn(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const { groups } of text
    .replace(BYTE_ORDER_MARK, "")
    .matchAll(ASSIGNMENT)) {
    const { name, double, single, back, bare } = groups ?? {};
    if (name !== undefined) {
      values.set(
        name,
        double === undefined
          ? (single ?? back ?? bare?.trim() ?? "")
          : unescaped(double),
      );
    }
  }
  return values;
}

export class NodeEnvFileAdapter implements EnvFilePort {
  public async read(repoRoot: string): Promise<EnvFileRead> {
    const path = join(repoRoot, ENV_FILE);
    try {
      if (!(await stat(path)).isFile()) {
        return { state: "unreadable" };
      }
      return { state: "read", values: valuesIn(await readFile(path, "utf8")) };
    } catch (error) {
      return error instanceof Error && Reflect.get(error, "code") === "ENOENT"
        ? { state: "absent" }
        : { state: "unreadable" };
    }
  }
}
