import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { type TestContext, test } from "node:test";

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
       await enterQueue(${JSON.stringify(FIRST)}, { port: ${port} });
       process.stdout.write("held");`,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  context.after(() => child.kill("SIGKILL"));
  assert.ok(child.stdout !== null);
  await once(child.stdout, "data");
  return child;
}

test("a suite waits for the one that runs, says which, and starts when it ends", async () => {
  const port = await freePort();
  const said = listener();
  const leaveFirst = await enterQueue(FIRST, { port });
  let entered = false;
  const second = enterQueue(SECOND, { port, say: said.say }).then((leave) => {
    entered = true;
    return leave;
  });

  const line = await said.next();
  assert.match(line, /waiting for `turbo run test` in \/repos\/first/u);
  assert.equal(entered, false);

  leaveFirst();
  (await second)();
});

test("a suite killed without a chance to clean up frees the queue", async (context) => {
  const port = await freePort();
  const said = listener();
  const holder = await holderProcess(context, port);
  const second = enterQueue(SECOND, { port, say: said.say });
  await said.next();

  holder.kill("SIGKILL");

  (await second)();
  assert.equal(said.lines.length, 1);
});

test("the suites that wait take their turn one at a time", async () => {
  const port = await freePort();
  const leaveFirst = await enterQueue(FIRST, { port });
  let running = 0;
  let most = 0;
  const waiting = [1, 2, 3].map(async () => {
    const leave = await enterQueue(SECOND, { port, say: () => undefined });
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
  const leaveFirst = await enterQueue(FIRST, { port });

  const leave = await enterQueue(SECOND, {
    port,
    longestWaitMs: 50,
    say: said.say,
  });

  assert.match(said.lines.at(-1) ?? "", /waited long enough/u);
  leave();
  leaveFirst();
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
      port,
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
