import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { packageDirOf } from "./vitest-launch.mts";

export interface OracleSpec {
  path: string;
  file: string;
  packageDir: string;
  owns: string[];
  suites: string[];
}

const SOURCES = "{packages,apps}/*/src/**/*.ts";
const SUITE_CALL = /^\s*(\w+Suite)\s*(?:<|\()/gmu;
const ORACLE_IMPORT =
  /from "[^"]*\/test-utils\/[^"]*suite"|from "[^"]*\/test-utils\/oracle"/u;
const OWNS = /\bowns: \[([^\]]*)\]/gu;

const ENGINE = "src/test-utils/{oracle,port-,service-}*.ts";
const HELPER = /from "@repo\/core\/(test-utils\/[^"]+)"/gu;

export function calibrationKey({
  file,
  path,
  packageDir,
  owns,
}: OracleSpec): string {
  const repo = file.slice(0, -path.length);
  const helpers = [...readFileSync(file, "utf8").matchAll(HELPER)].map(
    ([, helper]) => join(packageDir, "src", `${helper ?? ""}.ts`),
  );
  const engine = globSync(ENGINE, { cwd: packageDir })
    .filter((name) => !name.endsWith(".spec.ts"))
    .map((name) => join(packageDir, name));
  const files = new Set([
    file,
    ...owns.map((owned) => join(repo, owned)),
    ...helpers,
    ...engine,
  ]);
  const hash = createHash("sha256");
  for (const name of [...files].toSorted((a, b) => a.localeCompare(b))) {
    hash.update(relative(repo, name));
    hash.update(readFileSync(name));
  }
  return hash.digest("hex");
}

export function sourceFiles(repo: string): string[] {
  return globSync(SOURCES, { cwd: repo })
    .filter((path) => !path.includes("node_modules"))
    .toSorted((left, right) => left.localeCompare(right));
}

export function ownedFilesIn(text: string): string[] {
  return [
    ...new Set(
      [...text.matchAll(OWNS)].flatMap(([, list = ""]) =>
        [...list.matchAll(/"([^"]+)"/gu)].map(([, path]) => path ?? ""),
      ),
    ),
  ];
}

export function suitesIn(text: string): string[] {
  if (!ORACLE_IMPORT.test(text)) return [];
  return [...text.matchAll(SUITE_CALL)].map(([, name]) => name ?? "");
}

export function oracleSpecs(
  repo: string,
  files: readonly string[],
): OracleSpec[] {
  return files
    .filter(
      (path) => path.endsWith(".spec.ts") && !path.includes("/test-utils/"),
    )
    .flatMap((path) => {
      const file = join(repo, path);
      const text = readFileSync(file, "utf8");
      const suites = suitesIn(text);
      return suites.length === 0
        ? []
        : [
            {
              path,
              file,
              packageDir: packageDirOf(file),
              owns: ownedFilesIn(text),
              suites,
            },
          ];
    });
}
