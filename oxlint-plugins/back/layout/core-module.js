import { existsSync, readdirSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

import { segments, toPosix } from "../../kit/paths.js";
import { runnerRole } from "../core/core-surface.js";

const folderVocabulary = new Map(
  [
    [
      "domain",
      "aggregate entity vo event domain-service types exceptions stub catalog",
      "aggregate entity vo domain-service catalog",
    ],
    ["database", "repository port model tables", "repository"],
    [
      "adapters",
      "port adapter client mapper schema types constants config template fixture",
      "adapter client mapper",
    ],
    ["mappers", "mapper dto", "mapper"],
    ["services", "service types config port", "service"],
    [
      "commands",
      "command command-handler dto stub types prompt",
      "command-handler dto",
    ],
    ["queries", "query query-handler dto", "query-handler"],
    [
      "middleware",
      "middleware filter interceptor",
      "middleware filter interceptor",
    ],
  ].map(([folder, suffixes, testedSuffixes]) => [
    folder,
    {
      suffixes: splitWordList(suffixes),
      testedSuffixes: splitWordList(testedSuffixes),
    },
  ]),
);

export const knownFolders = [...folderVocabulary.keys()];

const runnerFolderVocabulary = {
  suffixes: [runnerRole],
  testedSuffixes: [runnerRole],
};

export const databaseShapes = splitWordList(
  "repository in-memory.repository repository.port model tables",
);

export const rootRoles = [
  ...splitWordList("module service config decorators"),
  runnerRole,
];

export const testedRootRoles = ["service", runnerRole];

export const specExceptions = splitWordList("config/config.config.spec.ts");

export const portlessModules = splitWordList("database config logging health");

const coreSourcePath = ["packages", "core", "src"];
const sourceExtensions = new Set([".ts", ".tsx"]);
const nestModuleDirectoryCache = new Map();
const categoryByDirectory = new Map();

export function locateInCoreModule(filename) {
  if (toPosix(filename) !== filename) return null;
  const parts = segments(filename);
  const modulesDepth = parts.lastIndexOf("modules");
  if (!sitsUnderCoreSource(parts, modulesDepth)) return null;
  const [moduleName, ...inner] = parts.slice(modulesDepth + 1);
  if (inner.length === 0) return null;
  const directory = resolveModuleDirectory(
    filename,
    parts.slice(0, modulesDepth + 2),
  );
  if (!isNestModuleDirectory(directory, moduleName)) return null;
  const fileName = inner.at(-1);
  const folders = inner.slice(0, -1);
  return {
    moduleName,
    directory,
    fileName,
    folder: folders[0] ?? null,
    location: [moduleName, ...folders, ""].join("/"),
    modulePath: [moduleName, ...inner].join("/"),
    isModuleFile:
      folders.length === 0 && fileName === `${moduleName}.module.ts`,
  };
}

export function isRunnerFolder(directory, folder) {
  return (
    folder !== null &&
    !folderVocabulary.has(folder) &&
    existsSync(join(directory, folder, `${folder}.${runnerRole}.ts`))
  );
}

export function readFolderVocabulary({ directory, folder }) {
  if (folder === null) return null;
  return (
    folderVocabulary.get(folder) ??
    (isRunnerFolder(directory, folder) ? runnerFolderVocabulary : null)
  );
}

const SPEC_KIND_WORDS = new Set(["perf", "oracle"]);

export function readSourceName(fileName) {
  const extensionStart = fileName.lastIndexOf(".");
  const extension = fileName.slice(extensionStart);
  if (extensionStart === -1 || !sourceExtensions.has(extension)) return null;
  const words = fileName.slice(0, extensionStart).split(".");
  const isSpec = words.length > 1 && words.at(-1) === "spec";
  if (isSpec) words.pop();
  if (isSpec && words.length > 1 && SPEC_KIND_WORDS.has(words.at(-1))) {
    words.pop();
  }
  return { extension, isSpec, words };
}

export function separateLeadingWord(words) {
  const [leading, ...trailing] = words;
  return {
    leading,
    trailing: trailing.length === 0 ? null : trailing.join("."),
  };
}

export function readFolderSuffix(words) {
  return words.length > 1 ? words.at(-1) : null;
}

export function listInBackticks(words) {
  return words.map((word) => `\`${word}\``).join(", ");
}

export function reportWholeFile(context, message) {
  if (message === null) return {};
  return {
    Program(node) {
      context.report({ node, message });
    },
  };
}

export function isAsciiLetterOrDigit(char) {
  if (typeof char !== "string" || char.length !== 1) return false;
  return (
    isAsciiUppercase(char) ||
    (char >= "a" && char <= "z") ||
    (char >= "0" && char <= "9")
  );
}

export function isAsciiUppercase(char) {
  return (
    typeof char === "string" && char.length === 1 && char >= "A" && char <= "Z"
  );
}

export function listCapabilityFolders(directory) {
  return listSubfolders(join(directory, "adapters"));
}

export function classifyModule(directory, moduleName) {
  if (!categoryByDirectory.has(directory)) {
    categoryByDirectory.set(
      directory,
      inspectModuleTree(directory, moduleName),
    );
  }
  return categoryByDirectory.get(directory);
}

function inspectModuleTree(directory, moduleName) {
  if (portlessModules.includes(moduleName)) {
    const evidence = collectCategoryEvidence(directory, moduleName);
    return evidence.length === 0
      ? { kind: "exempt" }
      : { kind: "outgrown", evidence };
  }
  const ownsDomainOrStorage = ["domain", "database"].some((entry) =>
    existsSync(join(directory, entry)),
  );
  if (ownsDomainOrStorage) return { kind: "business" };
  return listCapabilityFolders(directory).length > 0
    ? { kind: "technical" }
    : { kind: "unclassified" };
}

function collectCategoryEvidence(directory, moduleName) {
  const ownPort = `adapters/${moduleName}/${moduleName}.port.ts`;
  const repositories = listSubfolders(join(directory, "database")).map(
    (store) => `database/${store}/${store}.repository.ts`,
  );
  return [ownPort, ...repositories].filter((relative) =>
    existsSync(join(directory, relative)),
  );
}

function listSubfolders(directory) {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function sitsUnderCoreSource(parts, modulesDepth) {
  const start = modulesDepth - coreSourcePath.length;
  return (
    start >= 0 &&
    coreSourcePath.every((word, offset) => parts[start + offset] === word)
  );
}

function resolveModuleDirectory(filename, directoryParts) {
  return isAbsolute(filename)
    ? join("/", ...directoryParts)
    : resolve(process.cwd(), ...directoryParts);
}

function isNestModuleDirectory(directory, moduleName) {
  if (!nestModuleDirectoryCache.has(directory)) {
    nestModuleDirectoryCache.set(
      directory,
      existsSync(join(directory, `${moduleName}.module.ts`)),
    );
  }
  return nestModuleDirectoryCache.get(directory);
}

function splitWordList(text) {
  return text.split(" ").filter((word) => word !== "");
}
