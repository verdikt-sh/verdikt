import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import {
  type LoggedMessages,
  loggedIn,
  sourcesUnder,
} from "./log-messages.mts";

export const GENERATE = "pnpm log-messages:generate";

export const GENERATED =
  "packages/core/src/modules/problem-report/domain/diagnostics/log-messages.gen.ts";

export const NEST_LOGGER =
  "packages/core/src/modules/logging/services/nest-logger/nest-logger.service.ts";

const ROOT = join(import.meta.dirname, "../..");

const SOURCES = [
  "apps/desktop/src",
  "packages/core/src",
  "packages/db/src",
  "packages/host/src",
  "packages/logging/src",
  "packages/sdk/src",
];

const LEFT_OUT_OF_DIAGNOSTICS: ReadonlySet<string> = new Set([
  "activity",
  "renderer source",
  "test load query failed",
  "the fake team could not change its card",
]);

export interface LoggingFile {
  file: string;
  messages: LoggedMessages;
}

export function loggingFiles(): LoggingFile[] {
  return SOURCES.flatMap((folder) => sourcesUnder(join(ROOT, folder)))
    .map((file) => ({
      file: relative(ROOT, file).replaceAll("\\", "/"),
      messages: loggedIn(file),
    }))
    .filter(({ file }) => file !== NEST_LOGGER);
}

export function generatedFrom(logged: readonly LoggingFile[]): string {
  const literals = new Set(
    logged.flatMap(({ messages }) => [...messages.literals]),
  );
  const lines = [...literals]
    .filter((message) => !LEFT_OUT_OF_DIAGNOSTICS.has(message))
    .toSorted()
    .map((message) => `  ${JSON.stringify(message)},\n`);
  return `export const GENERATED_LOG_MESSAGES: readonly string[] = [\n${lines.join("")}];\n`;
}

export function generatedOnDisk(): string | null {
  const path = join(ROOT, GENERATED);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

export function writeLogMessages(): boolean {
  const text = generatedFrom(loggingFiles());
  if (generatedOnDisk() === text) return false;
  writeFileSync(join(ROOT, GENERATED), text);
  return true;
}

if (process.argv[1] === import.meta.filename) {
  const outcome = writeLogMessages() ? "written" : "already up to date";
  console.log(`log-messages: ${GENERATED} ${outcome}`);
}
