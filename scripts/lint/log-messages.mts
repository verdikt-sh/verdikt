import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

interface LoggedTemplate {
  text: string;
  pattern: RegExp;
}

export interface LoggedMessages {
  literals: ReadonlySet<string>;
  templates: readonly LoggedTemplate[];
  unread: boolean;
  strings: ReadonlySet<string>;
}

const LOG_CALL =
  /(?:(?:\b(?:\w*logger|log|logging|root)|\))\??\s*\.\s*(?:trace|debug|info|warn|error|fatal)|\b\w*logger\[[^\]]*(?:\[[^\]]*\])?\])\s*\(\s*/giu;

const STRING = /"(?:[^"\\\n]|\\.)*"/gu;

const MESSAGE = /(?:"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)(?=\s*[,)])/uy;

const PLACEHOLDER = /\$\{[^}]*\}/u;

const LEFT_OUT =
  /\.(?:spec|test)\.tsx?$|\.d\.ts$|\/(?:test-utils|dist|e2e|node_modules)\/|\/fake-[^/]*$/u;

export function sourcesUnder(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((file) => join(folder, file))
    .filter((file) => /\.tsx?$/u.test(file) && !LEFT_OUT.test(file));
}

export function loggedIn(file: string): LoggedMessages {
  return loggedBy(readFileSync(file, "utf8"));
}

export function loggedBy(source: string): LoggedMessages {
  const literals = new Set<string>();
  const templates: LoggedTemplate[] = [];
  let unread = false;
  for (const call of source.matchAll(LOG_CALL)) {
    MESSAGE.lastIndex = call.index + call[0].length;
    const message = MESSAGE.exec(source)?.[0] ?? null;
    if (message === null) {
      unread = true;
    } else if (message.startsWith('"')) {
      literals.add(textOf(message));
    } else {
      templates.push(templateOf(message));
    }
  }
  const strings = new Set(
    [...source.matchAll(STRING)].map(([written]) => textOf(written)),
  );
  return { literals, templates, unread, strings };
}

function templateOf(written: string): LoggedTemplate {
  const text = written.slice(1, -1);
  const parts = text.split(PLACEHOLDER);
  return {
    text,
    pattern: new RegExp(`^${parts.map(escaped).join(".+")}$`, "u"),
  };
}

function textOf(written: string): string {
  return written.slice(1, -1).replaceAll(/\\(.)/gu, "$1");
}

function escaped(part: string): string {
  return part.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);
}
