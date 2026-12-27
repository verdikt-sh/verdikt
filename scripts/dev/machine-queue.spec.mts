import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { type Socket, createServer } from "node:net";
import { type TestContext, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { enterQueue, skipsQueue } from "./machine-queue.mts";

const FIRST = { folder: "/repos/first", command: "turbo run test" };
const SECOND = { folder: "/repos/second", command: "turbo run test:e2e" };

async function freePort(): Promise<number> {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  await once(server, "close");
  assert.ok(typeof address === "object" && address !== null);
  return address.port;
}

type Said = {
  lines: string[];
  say: (line: string) => void;
  next: () => Promise<string>;
};

function listener(): Said {
  const lines: string[] = [];
  const { promise, resolve } = Promise.withResolvers<string>();
  return {
    lines,
    say: (line) => {
      lines.push(line);
      resolve(line);
    },
    next: () => promise,
  };
}

async function holderProcess(
  context: TestContext,
  port: number,
): Promise<ChildProcess> {
  const module = new URL("machine-queue.mts", import.meta.url).href;
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { enterQueue } = await import(${JSON.stringify(module)});
       await enterQueue(${JSON.stringify(FIRST)}, { ports: [${port}] });
       process.stdout.write("held");`,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  context.after(() => child.kill("SIGKILL"));
  assert.ok(child.stdout !== null);
  await once(child.stdout, "data");
  return child;
}

async function busyPlace(
  context: TestContext,
  port: number,
): Promise<() => void> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => socket.destroy());
    socket.on("close", () => sockets.delete(socket));
    socket.write(`${JSON.stringify({ queue: "machine-queue", ...FIRST })}\n`);
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const changeHands = (): void => {
    for (const socket of sockets) socket.destroy();
  };
  context.after(() => {
    server.close();
    changeHands();
  });
  return changeHands;
}

test("a suite waits for the one that runs, says which, and starts when it ends", async () => {
  const port = await freePort();
  const said = listener();
  const leaveFirst = await enterQueue(FIRST, { ports: [port] });
  let entered = false;
  const second = enterQueue(SECOND, { ports: [port], say: said.say }).then(
    (leave) => {
      entered = true;
      return leave;
    },
  );

  const line = await said.next();
  assert.match(
    line,
    /waiting since \d\d:\d\d for `turbo run test` in \/repos\/first/u,
  );
  assert.equal(entered, false);

  leaveFirst();
  (await second)();
});

test("a suite killed without a chance to clean up frees the queue", async (context) => {
  const port = await freePort();
  const said = listener();
  const holder = await holderProcess(context, port);
  const second = enterQueue(SECOND, { ports: [port], say: said.say });
  await said.next();

  holder.kill("SIGKILL");

  (await second)();
  assert.equal(said.lines.length, 1);
});

test("the suites that wait take their turn one at a time", async () => {
  const port = await freePort();
  const leaveFirst = await enterQueue(FIRST, { ports: [port] });
  let running = 0;
  let most = 0;
  const waiting = [1, 2, 3].map(async () => {
    const leave = await enterQueue(SECOND, {
      ports: [port],
      say: () => undefined,
    });
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
    leave();
  });

  leaveFirst();
  await Promise.all(waiting);

  assert.equal(most, 1);
});

test("a suite that waited long enough runs beside the other", async () => {
  const port = await freePort();
  const said = listener();
  const leaveFirst = await enterQueue(FIRST, { ports: [port] });

  const leave = await enterQueue(SECOND, {
    ports: [port],
    longestWaitMs: 50,
    say: said.say,
  });

  assert.match(said.lines.at(-1) ?? "", /waited long enough/u);
  leave();
  leaveFirst();
});

test("the count restarts when another suite takes the turn", async (context) => {
  const port = await freePort();
  const said = listener();
  const changeHands = await busyPlace(context, port);
  const waiter = enterQueue(SECOND, {
    ports: [port],
    longestWaitMs: 500,
    say: said.say,
  });
  await said.next();
  await sleep(100);
  const changedAt = performance.now();
  changeHands();

  (await waiter)();

  assert.ok(performance.now() - changedAt >= 490);
});

test("a suite that waits says again what it waits for", async () => {
  const port = await freePort();
  const lines: string[] = [];
  const { promise: reminded, resolve } = Promise.withResolvers<void>();
  const leaveFirst = await enterQueue(FIRST, { ports: [port] });
  const second = enterQueue(SECOND, {
    ports: [port],
    remindMs: 20,
    say: (line) => {
      lines.push(line);
      if (lines.length === 3) resolve();
    },
  });

  await reminded;
  leaveFirst();
  (await second)();

  assert.equal(new Set(lines).size, 1);
});

for (const freed of [0, 1]) {
  test(`with two places, two suites run and a third takes place ${freed + 1} when it frees first`, async () => {
    const ports = [await freePort(), await freePort()];
    const said = listener();
    const leaves = [
      await enterQueue(FIRST, { ports }),
      await enterQueue(SECOND, { ports }),
    ];
    const third = enterQueue(FIRST, { ports, say: said.say });

    assert.match(
      await said.next(),
      /`turbo run test` in \/repos\/first or `turbo run test:e2e` in \/repos\/second/u,
    );
    leaves[freed]?.();

    (await third)();
    assert.equal(said.lines.length, 1);
    leaves[1 - freed]?.();
  });
}

test("a hung holder is still counted when the other place changes hands", async (context) => {
  const [hung, busy] = [await freePort(), await freePort()];
  const said = listener();
  const leaveHung = await enterQueue(FIRST, { ports: [hung] });
  const changing = setInterval(await busyPlace(context, busy), 20);
  context.after(() => clearInterval(changing));

  const leave = await enterQueue(SECOND, {
    ports: [hung, busy],
    longestWaitMs: 200,
    say: said.say,
  });

  assert.match(said.lines.at(-1) ?? "", /waited long enough/u);
  leave();
  leaveHung();
});

test("another program on one place leaves the other place to wait for", async () => {
  const ports = [await freePort(), await freePort()];
  const lines: string[] = [];
  const { promise: ignored, resolve } = Promise.withResolvers<void>();
  const other = createServer((socket) => {
    socket.on("error", () => socket.destroy());
    socket.write("HTTP/1.1 400 Bad Request\n");
  });
  other.listen(ports[0], "127.0.0.1");
  await once(other, "listening");
  const leaveFirst = await enterQueue(FIRST, { ports: ports.slice(1) });
  let entered = false;
  const second = enterQueue(SECOND, {
    ports,
    say: (line) => {
      lines.push(line);
      if (lines.length === 2) resolve();
    },
  }).then((leave) => {
    entered = true;
    return leave;
  });

  await ignored;
  assert.match(lines[0] ?? "", /not as a test suite of Verdikt: ignoring it/u);
  assert.match(lines[1] ?? "", /waiting since .* in \/repos\/first$/u);
  assert.equal(entered, false);

  leaveFirst();
  (await second)();
  other.close();
});

for (const [name, answer] of [
  ["says something else", "HTTP/1.1 400 Bad Request\n"],
  ["says nothing", null],
  ["hangs up", ""],
] as const) {
  test(`another program on the port that ${name} holds no suite back`, async () => {
    const port = await freePort();
    const said = listener();
    const other = createServer((socket) => {
      socket.on("error", () => socket.destroy());
      if (answer === "") socket.end();
      else if (answer !== null) socket.write(answer);
    });
    other.listen(port, "127.0.0.1");
    await once(other, "listening");

    const leave = await enterQueue(SECOND, {
      ports: [port],
      answerMs: 50,
      say: said.say,
    });

    assert.match(said.lines.at(-1) ?? "", /not as a test suite of Verdikt/u);
    leave();
    other.close();
  });
}

test("the queue is skipped in the CI, inside a suite that holds it, and for named specs", () => {
  const suite = ["turbo", "run", "test:e2e:all", "--"];

  assert.equal(skipsQueue(suite, {}), false);
  assert.equal(skipsQueue([...suite, "--grep", "@macos"], {}), false);
  assert.equal(skipsQueue(suite, { CI: "true" }), true);
  assert.equal(skipsQueue(suite, { VERDIKT_MACHINE_QUEUE: "held" }), true);
  assert.equal(skipsQueue([...suite, "e2e/archive.spec.ts"], {}), true);
  assert.equal(skipsQueue([...suite, "--list"], {}), true);
});

test("a run that skips the queue does not tell its children that it holds it", () => {
  const { CI: _ci, VERDIKT_MACHINE_QUEUE: _held, ...env } = process.env;
  const seen = execFileSync(
    process.execPath,
    [
      new URL("machine-queue.mts", import.meta.url).pathname,
      process.execPath,
      "-p",
      "String(process.env.VERDIKT_MACHINE_QUEUE)",
      "e2e/archive.spec.ts",
    ],
    { env, encoding: "utf8" },
  );

  assert.equal(seen.trim(), "undefined");
});
