import { Test, type TestingModule } from "@nestjs/testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/in-memory-database-dialect.adapter";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { FakeServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/fake-server-api.adapter";
import { SERVER_API_PORT } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  BACKGROUND,
  HostStoppedError,
  PortCalls,
  type Verdict,
} from "@repo/core/test-utils/port-calls";
import { statementOf } from "@repo/core/test-utils/port-calls-database";
import { Kysely } from "kysely";
import { afterEach, describe, expect, it, vi } from "vitest";

const RUN: Verdict = { kind: "run" };

const SESSION = { origin: "https://verdikt.northwind.dev", token: "t" };

class Disk {
  readonly #files = new Map<string, string>();

  public shown(path: string): string {
    return `~/${path}`;
  }

  public read(path: string): Promise<string | null> {
    return Promise.resolve(this.#files.get(path) ?? null);
  }

  public write(path: string, text: string): Promise<void> {
    this.#files.set(path, text);
    return Promise.resolve();
  }

  public async append(path: string, text: string): Promise<void> {
    await this.write(path, `${(await this.read(path)) ?? ""}${text}`);
  }
}

async function watchedDisk(): Promise<{ disk: Disk; ports: PortCalls }> {
  const disk = new Disk();
  const ports = new PortCalls();
  ports.watch({ port: "DISK", adapter: disk });
  await disk.read("a");
  await disk.write("a", "");
  await disk.append("a", "");
  return { disk, ports };
}

describe("PortCalls", () => {
  it("numbers the calls of a port with the operation that made them", async () => {
    const { disk, ports } = await watchedDisk();
    ports.control(() => RUN);

    await ports.inOperation("save", async () => {
      await disk.write("a", "one");
      await disk.read("a");
    });
    await disk.read("b");

    expect(
      ports.calls.map(({ number, operation, name }) => ({
        number,
        operation,
        name,
      })),
    ).toEqual([
      { number: 1, operation: "save", name: "DISK.write" },
      { number: 2, operation: "save", name: "DISK.read" },
      { number: 3, operation: BACKGROUND, name: "DISK.read" },
    ]);
  });

  it("counts once a call that uses other methods of the same port", async () => {
    const { disk, ports } = await watchedDisk();
    ports.control(() => RUN);

    await disk.append("a", "one");
    await disk.read("a");

    expect(ports.calls.map(({ name }) => name)).toEqual([
      "DISK.append",
      "DISK.read",
    ]);
  });

  it("says a method it had never met was let through, and which ones answer at once", async () => {
    const disk = new Disk();
    const ports = new PortCalls();
    ports.watch({ port: "DISK", adapter: disk });
    ports.control(() => RUN);
    await disk.read("a");
    disk.shown("a");

    expect(ports.learnedMethods).toBe(true);
    expect(ports.calls).toEqual([]);
    expect(ports.uncontrolled).toEqual(["DISK.shown"]);

    ports.control(() => RUN);
    await disk.read("a");

    expect(ports.learnedMethods).toBe(false);
    expect(ports.calls).toHaveLength(1);
  });

  it("rejects, answers, or runs then loses the answer, as decided", async () => {
    const { disk, ports } = await watchedDisk();
    const verdicts: Verdict[] = [
      { kind: "reject", error: new Error("refused") },
      { kind: "run-then-reject", error: new Error("lost") },
      { kind: "answer", value: "decreed" },
    ];
    ports.control(() => verdicts.shift() ?? RUN);

    await expect(disk.write("a", "one")).rejects.toThrow("refused");
    await expect(disk.write("b", "two")).rejects.toThrow("lost");
    await expect(disk.read("a")).resolves.toBe("decreed");
    await expect(disk.read("a")).resolves.toBe("");
    await expect(disk.read("b")).resolves.toBe("two");
  });

  it("lets no call through once the host stopped, until it starts again", async () => {
    const { disk, ports } = await watchedDisk();
    ports.control(() => {
      ports.stop();
      return RUN;
    });

    await expect(disk.write("a", "one")).rejects.toThrow(HostStoppedError);
    ports.release();
    await expect(disk.write("a", "two")).rejects.toThrow(HostStoppedError);
    ports.start();
    await expect(disk.read("a")).resolves.toBe("");
  });
});

async function watchedServer(): Promise<{
  server: FakeServerApiAdapter;
  ports: PortCalls;
  app: TestingModule;
}> {
  const server = new FakeServerApiAdapter(null);
  const app = await Test.createTestingModule({
    providers: [{ provide: SERVER_API_PORT, useValue: server }],
  }).compile();
  const ports = new PortCalls();
  ports.watchModule(app);
  await server.me(SESSION);
  return { server, ports, app };
}

describe("PortCalls over a module", () => {
  it("watches the calls of the port, and not what the fake server calls inside", async () => {
    const { server, ports, app } = await watchedServer();
    ports.control(() => RUN);

    await server.me(SESSION);
    const closed = Promise.withResolvers<string>();
    server.watchPokes(SESSION, { poke: vi.fn(), closed: closed.resolve });

    await expect(closed.promise).resolves.toBe("unreachable");
    expect(ports.calls.map(({ name }) => name)).toEqual(["SERVER_API.me"]);
    expect(ports.uncontrolled).toEqual(["SERVER_API.watchPokes"]);
    await app.close();
  });

  it("watches the calls of each part of the port", async () => {
    const { server, ports, app } = await watchedServer();
    await server.documents.list(SESSION, "task");
    await server.frictions.report(SESSION, []);
    ports.control(() => RUN);

    await server.documents.list(SESSION, "task");
    await server.frictions.report(SESSION, []);

    expect(ports.calls.map(({ name }) => name)).toEqual([
      "SERVER_API.documents.list",
      "SERVER_API.frictions.report",
    ]);
    await app.close();
  });

  it("still stops the host at a call of the port", async () => {
    const { server, ports, app } = await watchedServer();
    ports.control(() => {
      ports.stop();
      return RUN;
    });

    await expect(server.me(SESSION)).rejects.toThrow(HostStoppedError);
    await app.close();
  });
});

interface Tables {
  note: { id: number; text: string };
}

function notes(db: Kysely<Tables>): Promise<{ id: number; text: string }[]> {
  return db.selectFrom("note").selectAll().orderBy("id").execute();
}

describe("PortCalls over a database", () => {
  const ends: (() => Promise<void> | void)[] = [];

  afterEach(async () => {
    for (const end of ends.splice(0)) await end();
  });

  async function database(ports: PortCalls): Promise<Kysely<Tables>> {
    ends.push(ports.controlDatabases());
    const db = new Kysely<Tables>({
      dialect: new InMemoryDatabaseDialectAdapter().createDialect(
        new FakeLoggerAdapter(),
      ),
    });
    ends.push(() => db.destroy());
    await db.schema
      .createTable("note")
      .addColumn("id", "integer")
      .addColumn("text", "text")
      .execute();
    return db;
  }

  it("counts a statement as one call and a transaction as one call", async () => {
    const ports = new PortCalls();
    const db = await database(ports);
    ports.control(() => RUN);

    await db.insertInto("note").values({ id: 1, text: "one" }).execute();
    await db.transaction().execute(async (trx) => {
      await trx.insertInto("note").values({ id: 2, text: "two" }).execute();
      await trx.updateTable("note").set({ text: "all" }).execute();
    });

    expect(
      ports.calls.map(({ name, statements }) => ({ name, statements })),
    ).toEqual([
      { name: "DATABASE.insert note", statements: [] },
      {
        name: "DATABASE.transaction",
        statements: ["insert note", "update note"],
      },
    ]);
    ports.release();
    await expect(notes(db)).resolves.toEqual([
      { id: 1, text: "all" },
      { id: 2, text: "all" },
    ]);
  });

  it("writes nothing of a transaction that fails, whether its call or its body did", async () => {
    const ports = new PortCalls();
    const db = await database(ports);
    const verdicts: Verdict[] = [
      { kind: "reject", error: new Error("disk full") },
    ];
    ports.control(() => verdicts.shift() ?? RUN);
    const write = (): Promise<void> =>
      db.transaction().execute(async (trx) => {
        await trx.insertInto("note").values({ id: 1, text: "one" }).execute();
        throw new Error("changed my mind");
      });

    await expect(write()).rejects.toThrow("disk full");
    await expect(write()).rejects.toThrow("changed my mind");
    await expect(notes(db)).resolves.toEqual([]);
  });

  it("lets other calls be met while one is held, and runs a transaction alone", async () => {
    const ports = new PortCalls();
    const db = await database(ports);
    const inside = Promise.withResolvers<void>();
    const leaves = Promise.withResolvers<void>();
    const writing = db.transaction().execute(async (trx) => {
      await trx.insertInto("note").values({ id: 1, text: "half" }).execute();
      inside.resolve();
      await leaves.promise;
      await trx.updateTable("note").set({ text: "whole" }).execute();
    });
    await inside.promise;
    const reading = notes(db);
    leaves.resolve();
    await writing;

    await expect(reading).resolves.toEqual([{ id: 1, text: "whole" }]);
  });

  it("closes the databases of a host that stopped, as its process would", async () => {
    const ports = new PortCalls();
    const db = await database(ports);
    ports.stop();

    await ports.closeDatabases();
    ports.start();

    await expect(notes(db)).rejects.toThrow("not open");
  });
});

describe("statementOf", () => {
  it.each([
    ['select "id" from "task" where "id" = ?', "select task"],
    ['insert into "task" ("id") values (?)', "insert task"],
    ['update "task" set "title" = ?', "update task"],
    ['delete from "task"', "delete task"],
    ["PRAGMA user_version", "pragma"],
  ])("names %s", (text, name) => {
    expect(statementOf(text)).toBe(name);
  });
});
