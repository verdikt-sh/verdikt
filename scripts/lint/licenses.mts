import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  desktopShippedDirs,
  LICENSE_FALLBACKS_DIR,
  noticesProblems,
  readShippedPackage,
  shipsCode,
} from "../../apps/desktop/scripts/lib/third-party-notices.ts";
import {
  isJsonObject,
  parseJsonObject,
  stringField,
  stringsField,
} from "../lib/json.mts";

export const RULE = "licenses";

const ALLOWED = new Set([
  "MIT",
  "MIT-0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "0BSD",
  "BlueOak-1.0.0",
  "Unlicense",
  "CC0-1.0",
  "Python-2.0",
  "MPL-2.0",
]);
const WAIVERS = [
  { name: /^@fontsource-variable\//, license: "OFL-1.1" },
  { name: /^caniuse-lite$/, license: "CC-BY-4.0" },
  { name: /^truncate-utf8-bytes$/, license: "WTFPL" },
  { name: /^argparse$/, license: "PSF-2.0" },
  { name: /^@pierre\/highlights$/, license: "apache-2.0" },
  { name: /^node$/, license: "Unknown" },
  { name: /^elkjs$/, license: "EPL-2.0" },
  { name: /^khroma$/, license: "Unknown" },
];
const FLAT_PARENTHESES = /^\(([^()]*)\)$/;
const OR = /\s+OR\s+/;

export type LicenseEntry = { name: string; versions: string[] };
export type LicenseReport = Record<string, LicenseEntry[]>;
export type Blocked = { name: string; versions: string[]; license: string };

function isAllowed(name: string, license: string): boolean {
  const expression = FLAT_PARENTHESES.exec(license)?.[1] ?? license;
  return expression
    .split(OR)
    .some(
      (term) =>
        ALLOWED.has(term) ||
        WAIVERS.some(
          (waiver) => waiver.license === term && waiver.name.test(name),
        ),
    );
}

export function blockedPackages(report: LicenseReport): Blocked[] {
  return Object.entries(report)
    .flatMap(([license, entries]) =>
      entries
        .filter(({ name }) => !isAllowed(name, license))
        .map(({ name, versions }) => ({ name, versions, license })),
    )
    .toSorted((left, right) => (left.name < right.name ? -1 : 1));
}

export function readLicenseReport(root: string): LicenseReport {
  if (!existsSync(join(root, "node_modules"))) {
    throw new Error(
      `${RULE}: node_modules is missing, and without it every package reads as Unknown. Run pnpm install first.`,
    );
  }
  const parsed = parseJsonObject(
    execFileSync("pnpm", ["licenses", "list", "-r", "--json"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }),
    "pnpm licenses list",
  );
  return Object.fromEntries(
    Object.entries(parsed).map(([license, entries]) => [
      license,
      licenseEntries(entries),
    ]),
  );
}

function licenseEntries(entries: unknown): LicenseEntry[] {
  if (!Array.isArray(entries)) return [];
  return entries.filter(isJsonObject).map((entry) => ({
    name: stringField(entry, "name") ?? "",
    versions: stringsField(entry, "versions"),
  }));
}

export function missingLicenseTexts(appDir: string, webDir: string): string[] {
  const fallbacksDir = join(appDir, LICENSE_FALLBACKS_DIR);
  const packages = desktopShippedDirs(appDir, webDir).flatMap((dir) => {
    const shipped = readShippedPackage(dir, fallbacksDir);
    return shipped.texts.length > 0 || shipsCode(dir) ? [shipped] : [];
  });
  return noticesProblems(packages, []);
}

function main(): void {
  const report = readLicenseReport(process.cwd());
  const count = Object.values(report).flat().length;
  console.log(`${RULE}: ${count} package(s) checked, this platform only`);
  const blocked = blockedPackages(report);
  for (const { name, versions, license } of blocked) {
    console.error(`${name}@${versions.join(", ")}: ${license}`);
  }
  if (blocked.length > 0) {
    console.error(
      `\n${RULE}: ${blocked.length} package(s) under a license outside the list in scripts/lint/licenses.mts. Replace the package, or add a waiver for it by name after reading its license.`,
    );
    process.exitCode = 1;
  }
  const appDir = join(process.cwd(), "apps", "desktop");
  const missing = missingLicenseTexts(
    appDir,
    join(process.cwd(), "apps", "web"),
  );
  for (const problem of missing) console.error(problem);
  if (missing.length > 0) {
    console.error(
      `\n${RULE}: ${missing.length} package(s) the desktop ships carry no license text. Add the text of its license under apps/desktop/${LICENSE_FALLBACKS_DIR}/ and name the package in LICENSE_FALLBACKS of apps/desktop/scripts/lib/third-party-notices.ts.`,
    );
    process.exitCode = 1;
  }
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  existsSync(entry) &&
  import.meta.url === pathToFileURL(realpathSync(entry)).href
)
  main();
