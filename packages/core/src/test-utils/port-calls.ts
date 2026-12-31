import { AsyncLocalStorage } from "node:async_hooks";

import type { INestApplicationContext } from "@nestjs/common";
import { ModulesContainer } from "@nestjs/core";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import {
  type DatabaseGate,
  gatedDialect,
} from "@repo/core/test-utils/port-calls-database";
import { PORT_METHODS, PORT_PARTS } from "@repo/core/test-utils/port-methods";
import type { Driver } from "kysely";
import { vi } from "vitest";

export interface PortCall {
  number: number;
  operation: string;
  name: string;
  statements: string[];
}

export type Verdict =
  | { kind: "run" }
  | { kind: "reject"; error: unknown }
  | { kind: "answer"; value: unknown }
  | { kind: "run-then-reject"; error: unknown };

export type Decide = (call: PortCall) => Verdict | Promise<Verdict>;

interface Place {
  operation: string;
  inside: { ended: boolean } | null;
}

type Method = (...args: unknown[]) => unknown;

export const BACKGROUND = "background";

const PORT_SUFFIX = "_PORT";
const DATABASE = "DATABASE";
const RUN = { kind: "run" } as const;
const NOT_CONTROLLED: ReadonlySet<string> = new Set([
  "CLOCK_PORT",
  "FILE_WATCHER_PORT",
]);

function isDialectFactory(
  value: unknown,
): value is SqliteDatabaseDialectAdapter["createDialect"] {
  return typeof value === "function";
}

export class HostStoppedError extends Error {
  public constructor() {
    super("the host stopped");
  }
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "then" in value &&
    typeof value.then === "function"
  );
}

function isMethod(value: unknown): value is Method {
  return typeof value === "function";
}

function methodsOf(port: object): string[] {
  const names = new Set<string>();
  for (
    let at: unknown = port;
    typeof at === "object" && at !== null && at !== Object.prototype;
    at = Object.getPrototypeOf(at)
  ) {
    for (const [name, { value }] of Object.entries(
      Object.getOwnPropertyDescriptors(at),
    )) {
      if (name !== "constructor" && isMethod(value)) names.add(name);
    }
  }
  return [...names];
}

export class PortCalls {
  readonly #place = new AsyncLocalStorage<Place>();
  readonly #asynchronous = new Set<string>();
  readonly #synchronous = new Set<string>();
  readonly #watched = new WeakSet();
  readonly #databases = new Set<Driver>();
  #calls: PortCall[] = [];
  #decide: Decide | null = null;
  #stopped = false;
  #learned = false;

  public get calls(): readonly PortCall[] {
    return this.#calls;
  }

  public get uncontrolled(): string[] {
    return [...this.#synchronous].toSorted();
  }

  public get learnedMethods(): boolean {
    return this.#learned;
  }

  public get isStopped(): boolean {
    return this.#stopped;
  }

  public controlDatabases(): () => void {
    const pass: DatabaseGate["pass"] = (name, run) =>
      this.#passDatabase(name, run);
    const opened: DatabaseGate["opened"] = (driver) => {
      this.#databases.add(driver);
    };
    const { prototype } = SqliteDatabaseDialectAdapter;
    const original: unknown = Reflect.get(prototype, "createDialect");
    if (!isDialectFactory(original))
      throw new Error("No SQLite dialect to gate");
    const spy = vi
      .spyOn(prototype, "createDialect")
      .mockImplementation(function createDialect(
        this: SqliteDatabaseDialectAdapter,
        logger,
      ) {
        return gatedDialect(original.call(this, logger), {
          pass,
          opened,
        });
      });
    return () => {
      spy.mockRestore();
      this.#databases.clear();
    };
  }

  public async closeDatabases(): Promise<void> {
    const open = [...this.#databases];
    this.#databases.clear();
    await Promise.all(open.map((driver) => driver.destroy()));
  }

  public watchModule(app: INestApplicationContext): void {
    for (const module of app.get(ModulesContainer).values()) {
      for (const [token, { instance }] of module.providers) {
        const name = typeof token === "symbol" ? token.description : undefined;
        if (
          name?.endsWith(PORT_SUFFIX) === true &&
          !NOT_CONTROLLED.has(name) &&
          typeof instance === "object" &&
          instance !== null
        ) {
          const port = name.slice(0, -PORT_SUFFIX.length);
          const methods = PORT_METHODS.get(port);
          this.watch({
            port,
            adapter: instance,
            ...(methods === undefined ? {} : { methods }),
          });
          this.#watchParts(port, instance);
        }
      }
    }
  }

  #watchParts(port: string, instance: object): void {
    for (const [part, methods] of PORT_PARTS.get(port) ?? []) {
      const adapter: unknown = Reflect.get(instance, part);
      if (typeof adapter !== "object" || adapter === null) {
        throw new Error(`${port} has no ${part}`);
      }
      this.watch({ port: `${port}.${part}`, adapter, methods });
    }
  }

  public watch({
    port,
    adapter,
    methods = methodsOf(adapter),
  }: {
    port: string;
    adapter: object;
    methods?: readonly string[];
  }): void {
    if (this.#watched.has(adapter)) return;
    this.#watched.add(adapter);
    for (const method of methods) {
      const original: unknown = Reflect.get(adapter, method);
      if (!isMethod(original)) throw new Error(`${port} has no ${method}`);
      Reflect.set(
        adapter,
        method,
        this.#wrapped(`${port}.${method}`, original.bind(adapter)),
      );
    }
  }

  public control(decide: Decide): void {
    this.#calls = [];
    this.#learned = false;
    this.#synchronous.clear();
    this.#decide = decide;
  }

  public release(): void {
    this.#decide = null;
  }

  public stop(): void {
    this.#stopped = true;
  }

  public start(): void {
    this.#stopped = false;
  }

  public inOperation<Result>(operation: string, work: () => Result): Result {
    return this.#place.run({ operation, inside: null }, work);
  }

  #wrapped(name: string, original: Method): Method {
    return (...args) => {
      const isNested = this.#place.getStore()?.inside?.ended === false;
      if (isNested) return original(...args);
      if (this.#asynchronous.has(name)) {
        return this.#passMethod(name, () => original(...args));
      }
      if (this.#stopped) throw new HostStoppedError();
      const answer = original(...args);
      if (isThenable(answer)) {
        this.#asynchronous.add(name);
        this.#learned = this.#learned || this.#decide !== null;
      } else if (this.#decide !== null) {
        this.#synchronous.add(name);
      }
      return answer;
    };
  }

  async #passMethod(name: string, run: () => unknown): Promise<unknown> {
    const verdict = await this.#enter(name);
    if (verdict.kind === "answer") return verdict.value;
    const answer = await this.#inside(async () => run());
    if (verdict.kind === "run-then-reject") throw verdict.error;
    return answer;
  }

  async #passDatabase<Result>(
    name: string,
    run: (statements: string[]) => Promise<Result>,
  ): Promise<Result> {
    const statements: string[] = [];
    const verdict = await this.#enter(`${DATABASE}.${name}`, statements);
    if (verdict.kind === "answer") {
      throw new Error("A database call cannot be answered without running");
    }
    const answer = await this.#inside(() => run(statements));
    if (verdict.kind === "run-then-reject") throw verdict.error;
    return answer;
  }

  async #enter(
    name: string,
    statements: string[] = [],
  ): Promise<Exclude<Verdict, { kind: "reject" }>> {
    this.#assertRunning();
    if (this.#decide === null) return RUN;
    const call: PortCall = {
      number: this.#calls.length + 1,
      operation: this.#operation(),
      name,
      statements,
    };
    this.#calls.push(call);
    const verdict = await this.#decide(call);
    this.#assertRunning();
    if (verdict.kind === "reject") throw verdict.error;
    return verdict;
  }

  #assertRunning(): void {
    if (this.#stopped) throw new HostStoppedError();
  }

  #operation(): string {
    return this.#place.getStore()?.operation ?? BACKGROUND;
  }

  async #inside<Result>(run: () => Promise<Result>): Promise<Result> {
    const inside = { ended: false };
    try {
      return await this.#place.run(
        { operation: this.#operation(), inside },
        run,
      );
    } finally {
      inside.ended = true;
    }
  }
}
