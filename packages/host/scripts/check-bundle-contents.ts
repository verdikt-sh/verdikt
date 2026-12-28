import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_ONLY = ["express", "@nestjs/platform-express", "pg"];
const LIGHT_ENTRIES = ["watchdog.mjs"];
const HEAVY_RUNTIME = /^(@nestjs\/|koffi$)/;
const STATIC_IMPORT = /(?:\bfrom|\bimport)\s*"([^"]+)"/g;
const BOOT_ENTRY = "main.mjs";
const SERVER_CLIENT = "@orpc/openapi-client";
const SERVER_CONTRACT_FILE =
  /packages\/server-contract\/src\/[^/]+\.contract\.ts$/;

const COMMAND_ENGINE =
  /packages\/(?:host\/src\/command\/(?:command-server|command-tree|runners\/.+)|sdk\/src\/[^/]+\.commands)\.ts$/;

const dist = fileURLToPath(new URL("../dist", import.meta.url));

function sourcesOf(file: string): string[] {
  const map: unknown = JSON.parse(readFileSync(join(dist, file), "utf8"));
  const sources: unknown =
    typeof map === "object" && map !== null
      ? Reflect.get(map, "sources")
      : null;
  return Array.isArray(sources)
    ? sources.filter((source) => typeof source === "string")
    : [];
}

function packageOf(source: string): string | null {
  const parts = source.split("/");
  const at = parts.lastIndexOf("node_modules");
  if (at === -1) {
    return null;
  }
  const [scope, name] = parts.slice(at + 1);
  if (scope === undefined) {
    return null;
  }
  return scope.startsWith("@") ? `${scope}/${name ?? ""}` : scope;
}

const maps = readdirSync(dist).filter((file) => file.endsWith(".mjs.map"));
const leaks = maps.flatMap((file) =>
  sourcesOf(file)
    .map(packageOf)
    .filter((name) => name !== null && SERVER_ONLY.includes(name))
    .map((name) => `${file}: ${String(name)}`),
);

function staticImportsOf(file: string): string[] {
  return [...readFileSync(join(dist, file), "utf8").matchAll(STATIC_IMPORT)]
    .map((match) => match[1])
    .filter((specifier) => specifier !== undefined);
}

function chunkClosure(entry: string): string[] {
  const seen = new Set<string>();
  const pending = [entry];
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    for (const specifier of staticImportsOf(file)) {
      if (specifier.startsWith("./")) {
        pending.push(specifier.slice(2));
      }
    }
  }
  return [...seen];
}

function heavyRuntimeIn(entry: string): string[] {
  return chunkClosure(entry).flatMap((file) => {
    const external = staticImportsOf(file).filter((specifier) =>
      HEAVY_RUNTIME.test(specifier),
    );
    const bundled = existsSync(join(dist, `${file}.map`))
      ? sourcesOf(`${file}.map`)
          .map(packageOf)
          .filter((name) => name !== null && HEAVY_RUNTIME.test(name))
      : [];
    return [...external, ...bundled].map(
      (name) => `${entry} (through ${file}): ${String(name)}`,
    );
  });
}

function sourcesAtBoot(isEager: (source: string) => boolean): string[] {
  const files = maps.length === 0 ? [] : chunkClosure(BOOT_ENTRY);
  return files.flatMap((file) =>
    existsSync(join(dist, `${file}.map`))
      ? sourcesOf(`${file}.map`)
          .filter(isEager)
          .map((source) => `${BOOT_ENTRY} (through ${file}): ${source}`)
      : [],
  );
}

const heavy = maps.length === 0 ? [] : LIGHT_ENTRIES.flatMap(heavyRuntimeIn);
const eager = sourcesAtBoot(
  (source) =>
    packageOf(source) === SERVER_CLIENT || SERVER_CONTRACT_FILE.test(source),
);
const commands = sourcesAtBoot((source) => COMMAND_ENGINE.test(source));

if (maps.length === 0) {
  console.error(`no source map in ${dist}: build the host first`);
  process.exitCode = 1;
} else if (heavy.length > 0) {
  console.error(
    `a runner outside Nest loads Nest or koffi:\n${[...new Set(heavy)].join("\n")}`,
  );
  process.exitCode = 1;
} else if (eager.length > 0) {
  console.error(
    `the host loads the server client before it is called:\n${[...new Set(eager)].join("\n")}`,
  );
  process.exitCode = 1;
} else if (commands.length > 0) {
  console.error(
    `the host loads the commands before the first one is typed:\n${[...new Set(commands)].join("\n")}`,
  );
  process.exitCode = 1;
} else if (leaks.length > 0) {
  console.error(
    `the host bundle contains server-only packages:\n${[...new Set(leaks)].join("\n")}`,
  );
  process.exitCode = 1;
} else {
  console.log(
    `host bundle free of ${SERVER_ONLY.join(", ")}, ${LIGHT_ENTRIES.join(", ")} free of Nest and koffi, ${BOOT_ENTRY} free of the server client and of the commands (${maps.length} chunks)`,
  );
}
