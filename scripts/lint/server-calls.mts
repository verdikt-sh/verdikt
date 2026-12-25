import { existsSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

import {
  CodeMap,
  type Declared,
  enclosing,
  HOST,
  isJudged,
  labelOf,
  SERVER,
} from "./server-calls-code.mts";
import { SERVER_CALLS, type ServerCalls } from "./server-calls-list.mts";

const RULE = "server-calls";
const LIST_FILE = "scripts/lint/server-calls-list.mts";
const WATCHED =
  /^(?:packages\/(?:core|host)\/tsconfig\.json$|scripts\/lint\/server-calls)/u;

type Reached = { chain: readonly string[]; waited: boolean };

export type ServerCallProblem = { at: string; message: string };

export function touchesServerCalls(file: string): boolean {
  return isJudged(file) || (WATCHED.test(file) && !file.endsWith(".spec.mts"));
}

export function serverCallProblems(
  root: string,
  list: ServerCalls,
): ServerCallProblem[] {
  const code = new CodeMap(root);
  const problems: ServerCallProblem[] = [];
  const used = new Set<string>([SERVER]);
  const isListed = (entries: ServerCalls[keyof ServerCalls], name: string) => {
    if (!Object.hasOwn(entries, name)) return false;
    used.add(name);
    return true;
  };
  const reached = new Map<Declared, Reached>();
  const waiting: Declared[] = [];
  const starting: Declared[] = [];
  const reach = (node: Declared, { chain, waited }: Reached): void => {
    const before = reached.get(node);
    if (before !== undefined && (before.waited || !waited)) return;
    reached.set(node, { chain: [labelOf(node), ...chain], waited });
    (waited ? waiting : starting).push(node);
  };
  const follow = (target: Declared, { chain, waited }: Reached): void => {
    const owner = code.moduleOf(target);
    const ports = code.implementedBy(target);
    if (ports.some((port) => !code.isOurs(port))) return;
    for (const port of ports) reach(port, { chain, waited });
    for (const access of code.accessesTo(target)) {
      const { node } = access;
      const caller = enclosing(node);
      const from = caller === null ? code.pathOf(node) : labelOf(caller);
      const module = code.moduleOf(node);
      const waits =
        waited && access.waited && !code.pathOf(node).startsWith(`${HOST}/`);
      const direct = owner === SERVER;
      if (caller !== null && (waits || module === SERVER)) {
        reach(caller, { chain, waited: waits });
      }
      if (
        module === owner ||
        !(waits || direct) ||
        isListed(list.modules, module) ||
        isListed(list.waits, `${from} > ${labelOf(target)}`) ||
        (!direct && caller !== null && code.isOnlyStarted(caller))
      ) {
        continue;
      }
      problems.push({
        at: code.at(node),
        message: `${from} ${direct ? "calls" : "waits for"} the server (${[from, ...chain].join(" > ")})`,
      });
    }
  };
  for (const call of code.serverApi()) {
    reach(call, { chain: [], waited: true });
  }
  for (const queue of [waiting, starting]) {
    for (const node of queue) {
      const found = reached.get(node);
      if (found?.waited === (queue === waiting)) follow(node, found);
    }
  }
  for (const node of code.connections()) {
    if (!isListed(list.connections, code.pathOf(node))) {
      problems.push({
        at: code.at(node),
        message:
          "opens a network connection, and is not listed; call the server through the server module, or list this file under connections with what it reaches",
      });
    }
  }
  for (const entries of Object.values(list)) {
    for (const name of Object.keys(entries)) {
      if (!used.has(name)) {
        problems.push({
          at: LIST_FILE,
          message: `nothing needs ${name} any more; remove it from the list`,
        });
      }
    }
  }
  return problems;
}

function main(): void {
  const problems = serverCallProblems(process.cwd(), SERVER_CALLS);
  for (const { at, message } of problems) console.error(`${at}: ${message}`);
  if (problems.length > 0) {
    console.error(
      `\n${RULE}: ${problems.length} problem(s). The screen never waits for the server: read and write what this machine keeps, and let the sync carry a write through an outbox (ADR-0118) and bring back what others wrote. To have the sync or a sender run sooner, call a method of it that returns at once, or publish an event. Add a wait to ${LIST_FILE}, with its reason, only for what this machine cannot hold, such as the document of another member.`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(`${RULE}: only the modules listed talk to the server`);
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  existsSync(entry) &&
  import.meta.url === pathToFileURL(realpathSync(entry)).href
)
  main();
