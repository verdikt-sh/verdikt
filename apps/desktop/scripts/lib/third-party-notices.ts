import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";

import {
  fieldOf,
  keysOfOptionalField,
  readJsonFile,
  stringField,
} from "./json-fields.ts";

const INSTALLED_PACKAGE =
  /(node_modules\/\.pnpm\/[^/]+\/node_modules\/(?:@[^/]+\/)?[^/]+)\//;
const LICENSE_FILE = /^(?:licen[cs]e|copying|notice)(?:[-._].*)?$/i;
const CSS_IMPORT = /^@import\s+"([^".][^"]*)"/gm;
const FONT_SUFFIX = /-[\w-]{8}\.woff2$/;
const FONT_PACKAGE_SCOPE = "@fontsource-variable/";
const RULE = "=".repeat(78);
const BARE_IMPORT = /(?:\bfrom\s+|\bimport\s*\(\s*)"([^".][^"]*)"/g;
const SOURCE_FILE = /\.tsx?$/;
const SPEC_FILE = /\.(?:spec|test)\.tsx?$/;
const NOT_BUNDLED = new Set(["electron"]);
const NOT_CODE = /(?:\.d\.[cm]?ts|\.md|^package\.json)$/i;
export const LICENSE_FALLBACKS_DIR = "third-party-licenses";
const LICENSE_FALLBACKS = [
  { name: /^@koromix\/koffi-/, file: "koffi.txt" },
  { name: /^fastdom$/, file: "fastdom.txt" },
  { name: /^lazy-val$/, file: "lazy-val.txt" },
  { name: /^react-remove-scroll-bar$/, file: "react-remove-scroll-bar.txt" },
  { name: /^strictdom$/, file: "strictdom.txt" },
  { name: /^@xterm\//, file: "xterm.txt" },
];
const EMBEDDED_LICENSES = [
  { name: /^@vscode\/ripgrep-/, files: ["ripgrep.txt", "pcre2.txt"] },
];

type LicenseText = { file: string; text: string };

export type ShippedPackage = {
  name: string;
  version: string;
  license: string;
  texts: LicenseText[];
};

export type Credit = { title: string; license: string; texts: LicenseText[] };

export function packageDirsInSources(sources: readonly string[]): string[] {
  const dirs = new Set<string>();
  for (const source of sources) {
    const match = INSTALLED_PACKAGE.exec(source);
    if (match?.[1] !== undefined) {
      dirs.add(match[1]);
    } else if (source.includes("node_modules/")) {
      throw new Error(`cannot tell which package ${source} belongs to`);
    }
  }
  return [...dirs].toSorted();
}

export function packageNamesInCss(css: string): string[] {
  const names = [...css.matchAll(CSS_IMPORT)].map((match) => {
    const parts = (match[1] ?? "").split("/");
    const taken = parts[0]?.startsWith("@") === true ? 2 : 1;
    return parts.slice(0, taken).join("/");
  });
  return [...new Set(names)].toSorted();
}

export function readShippedPackage(
  dir: string,
  fallbacksDir: string,
): ShippedPackage {
  const manifest = readJsonFile(join(dir, "package.json"));
  const name = stringField(manifest, "name");
  const version = stringField(manifest, "version");
  const declared = fieldOf(manifest, "license");
  const license =
    declared === undefined
      ? "Unknown"
      : typeof declared === "object"
        ? stringField(declared, "type")
        : stringField(manifest, "license");
  const texts = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map((entry) => entry.name)
    .toSorted()
    .map((file) => ({ file, text: readFileSync(join(dir, file), "utf8") }));
  const fallback = LICENSE_FALLBACKS.find(({ name: pattern }) =>
    pattern.test(name),
  );
  if (texts.length === 0 && fallback !== undefined) {
    const text = readFileSync(join(fallbacksDir, fallback.file), "utf8");
    texts.push({ file: fallback.file, text });
  }
  const embedded = EMBEDDED_LICENSES.filter(({ name: pattern }) =>
    pattern.test(name),
  ).flatMap(({ files }) => files);
  for (const file of embedded) {
    texts.push({ file, text: readFileSync(join(fallbacksDir, file), "utf8") });
  }
  return { name, version, license, texts };
}

export function noticesProblems(
  packages: readonly ShippedPackage[],
  fontFiles: readonly string[],
): string[] {
  const missing = packages
    .filter((shipped) => shipped.texts.length === 0)
    .map(
      ({ name, version }) => `${name}@${version} has no license text to ship`,
    );
  const fontPackages = packages
    .filter(({ name }) => name.startsWith(FONT_PACKAGE_SCOPE))
    .map(({ name }) => name.slice(FONT_PACKAGE_SCOPE.length));
  const orphans = fontFiles
    .filter(
      (file) =>
        !FONT_SUFFIX.test(file) ||
        !fontPackages.some((name) => file.startsWith(`${name}-`)),
    )
    .map((file) => `no package accounts for the font ${file}`);
  return [...missing, ...orphans];
}

function sectionOf({ title, license, texts }: Credit): string {
  return [
    RULE,
    title,
    `License: ${license}`,
    RULE,
    ...texts.flatMap(({ file, text }) => [`--- ${file} ---`, text.trim()]),
  ].join("\n\n");
}

export function renderNotices(
  packages: readonly ShippedPackage[],
  credits: readonly Credit[] = [],
): string {
  const unique = new Map(
    packages.map((shipped) => [`${shipped.name}@${shipped.version}`, shipped]),
  );
  const shipped = [...unique.entries()]
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([title, { license, texts }]) => ({ title, license, texts }));
  return `${[...shipped, ...credits].map(sectionOf).join("\n\n")}\n`;
}

function packageNamesImported(sources: readonly string[]): string[] {
  const names = sources.flatMap((source) =>
    [...source.matchAll(BARE_IMPORT)].map((match) => {
      const parts = (match[1] ?? "").split("/");
      const taken = parts[0]?.startsWith("@") === true ? 2 : 1;
      return parts.slice(0, taken).join("/");
    }),
  );
  return [...new Set(names)]
    .filter((name) => !name.startsWith("node:") && !NOT_BUNDLED.has(name))
    .toSorted();
}

function findInstalled(fromDir: string, name: string): string | null {
  let dir = fromDir;
  for (;;) {
    const candidate =
      basename(dir) === "node_modules"
        ? join(dir, name)
        : join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) {
      return realpathSync(candidate);
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function installedClosure(rootDirs: readonly string[]): string[] {
  const seen = new Set<string>();
  const queue = rootDirs.map((dir) => realpathSync(dir));
  for (let dir = queue.pop(); dir !== undefined; dir = queue.pop()) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    const manifest = readJsonFile(join(dir, "package.json"));
    for (const name of keysOfOptionalField(manifest, "dependencies")) {
      const found = findInstalled(dir, name);
      if (found === null) {
        throw new Error(`${name}, a dependency of ${dir}, is not installed`);
      }
      queue.push(found);
    }
    for (const name of keysOfOptionalField(manifest, "optionalDependencies")) {
      const found = findInstalled(dir, name);
      if (found !== null) queue.push(found);
    }
  }
  return [...seen]
    .filter((dir) => dir.includes(`${sep}node_modules${sep}`))
    .toSorted();
}

export function shipsCode(dir: string): boolean {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).some(
    (entry) => entry.isFile() && !NOT_CODE.test(entry.name),
  );
}

export function desktopShippedDirs(appDir: string, webDir: string): string[] {
  const srcDir = join(appDir, "src");
  const sources = readdirSync(srcDir, { recursive: true, encoding: "utf8" })
    .filter((file) => SOURCE_FILE.test(file) && !SPEC_FILE.test(file))
    .map((file) => readFileSync(join(srcDir, file), "utf8"));
  const imported = packageNamesImported(sources).map((name) => {
    const dir = findInstalled(appDir, name);
    if (dir === null) {
      throw new Error(`${name}, imported by ${srcDir}, is not installed`);
    }
    return dir;
  });
  return installedClosure([...imported, webDir]);
}
