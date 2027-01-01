import { tmpdir } from "node:os";

import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import { NodeProcessAdapter } from "@repo/core/modules/process/adapters/process/node-process.adapter";
import type {
  OutputPiece,
  ProcessPort,
  SpawnedProcess,
} from "@repo/core/modules/process/adapters/process/process.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { hostPlatform } from "@repo/core/test-utils/platform-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const MISSING_PID = 999_999;
const MISSING_DIRECTORY = "/verdikt-no-such-directory";
const WRITES_READY = ["-e", "process.stdout.write('ready')"];
const WRITES_TOO_MUCH = ["-e", "process.stdout.write('x'.repeat(100000))"];
const FAILS_ON_STDERR = [
  "-e",
  "process.stdout.write('out'); process.stderr.write('fatal: no'); process.exit(3)",
];
const ECHOES_ITS_INPUT = [
  "-e",
  "process.stdin.on('data', (bytes) => process.stdout.write('got ' + bytes));",
];
const ERRS_TOO_MUCH = ["-e", "process.stderr.write('e'.repeat(100000))"];
const WRITES_IN_TURN = [
  "-e",
  [
    "const later = (ms) => new Promise((done) => setTimeout(done, ms));",
    "(async () => {",
    "process.stdout.write('one\\n'); await later(40);",
    "process.stderr.write('two\\n'); await later(40);",
    "process.stdout.write('three\\n'); await later(40);",
    "process.stderr.write('fatal: last\\n'); process.exitCode = 3;",
    "})();",
  ].join(" "),
];
const LEAVES_A_CHILD = [
  "-e",
  "require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'inherit' }).unref(); process.stdout.write('parent\\n');",
];
const ANSWERS_EACH_LINE = [
  "-e",
  [
    "const lines = require('node:readline').createInterface({ input: process.stdin });",
    "lines.on('line', (line) => { process.stdout.write('heard ' + line + '\\n'); process.stderr.write('noted ' + line + '\\n'); });",
    "lines.on('close', () => { process.exitCode = 4; });",
  ].join(" "),
];
const IGNORES_ITS_INPUT = [
  "-e",
  "process.stdin.resume(); setTimeout(() => {}, 30000);",
];
const IN_TURN = [
  { stream: "out", text: "one\n" },
  { stream: "err", text: "two\n" },
  { stream: "out", text: "three\n" },
  { stream: "err", text: "fatal: last\n" },
] as const;

function byStream(pieces: OutputPiece[]): { out: string; err: string } {
  const decoder = new TextDecoder();
  const text = (stream: OutputPiece["stream"]): string =>
    pieces
      .filter((piece) => piece.stream === stream)
      .map((piece) => decoder.decode(piece.bytes))
      .join("");
  return { out: text("out"), err: text("err") };
}

function inTurn(pieces: OutputPiece[]): { stream: string; text: string }[] {
  const decoder = new TextDecoder();
  const joined: { stream: string; text: string }[] = [];
  for (const piece of pieces) {
    const text = decoder.decode(piece.bytes);
    const last = joined.at(-1);
    if (last?.stream === piece.stream) {
      last.text += text;
    } else {
      joined.push({ stream: piece.stream, text });
    }
  }
  return joined;
}

async function createNodeAdapter(): Promise<ProcessPort> {
  const adapter = new NodeProcessAdapter(
    new FakeLoggerAdapter(),
    hostPlatform(),
  );
  await adapter.onModuleInit();
  return adapter;
}

function createFakeAdapter(): Promise<FakeProcessAdapter> {
  const adapter = new FakeProcessAdapter();
  adapter.notDirectories.add(MISSING_DIRECTORY);
  adapter.notDirectories.add(process.execPath);
  adapter.answer({ command: process.execPath, args: WRITES_READY }, "ready");
  adapter.answer(
    { command: process.execPath, args: WRITES_TOO_MUCH },
    "x".repeat(100_000),
  );
  adapter.answerRun(
    { command: process.execPath, args: FAILS_ON_STDERR },
    { code: 3, output: "out", stderr: "fatal: no" },
  );
  adapter.answerRun(
    { command: process.execPath, args: ECHOES_ITS_INPUT },
    { output: (input) => `got ${input}` },
  );
  adapter.answerRun(
    { command: process.execPath, args: ERRS_TOO_MUCH },
    { stderr: "e".repeat(100_000) },
  );
  adapter.answerFollowed(
    { command: process.execPath, args: WRITES_IN_TURN },
    { pieces: [...IN_TURN], code: 3 },
  );
  adapter.answerFollowed(
    { command: process.execPath, args: ECHOES_ITS_INPUT },
    { pieces: (input) => [{ stream: "out", text: `got ${input}` }], code: 0 },
  );
  adapter.answerFollowed(
    { command: process.execPath, args: LEAVES_A_CHILD },
    { pieces: [{ stream: "out", text: "parent\n" }], code: 0 },
  );
  adapter.answerDialogue(
    { command: process.execPath, args: ANSWERS_EACH_LINE },
    {
      reply: (line) => [
        { stream: "out", text: `heard ${line}\n` },
        { stream: "err", text: `noted ${line}\n` },
      ],
      code: 4,
      exitsOnEnd: true,
    },
  );
  return Promise.resolve(adapter);
}

describe.each([
  ["FakeProcessAdapter", createFakeAdapter],
  ["NodeProcessAdapter", createNodeAdapter],
])("%s keeps the process port's contract", (_name, create) => {
  let adapter: ProcessPort;
  const spawned: number[] = [];

  async function spawnIdle(): Promise<SpawnedProcess> {
    adapter = await create();
    const child = await adapter.spawn({
      command: process.execPath,
      args: ["-e", "setTimeout(() => {}, 30000)"],
      cwd: tmpdir(),
      env: {},
    });
    spawned.push(child.pid);
    return child;
  }

  afterEach(() => {
    for (const pid of spawned.splice(0)) {
      adapter.signal({ pgid: pid }, "SIGKILL");
    }
  });

  it("starts a process alone in its group and lists it", async () => {
    const { pid } = await spawnIdle();

    const rows = await adapter.readTable();

    expect(rows.find((row) => row.pid === pid)).toMatchObject({
      pid,
      pgid: pid,
      ppid: adapter.selfPid(),
      isZombie: false,
    });
  });

  it("lists the process it runs in", async () => {
    adapter = await create();

    const rows = await adapter.readTable();

    expect(rows.some((row) => row.pid === adapter.selfPid())).toBe(true);
  });

  it.each(["SIGHUP", "SIGTERM", "SIGKILL"] as const)(
    "resolves exited with %s once signalled, and stops listing the process",
    async (signal) => {
      const { pid, exited } = await spawnIdle();

      expect(adapter.signal({ pgid: pid }, signal)).toBe("sent");

      await expect(exited).resolves.toEqual({
        code: null,
        signal,
        error: null,
      });
      const rows = await adapter.readTable();
      expect(rows.some((row) => row.pid === pid)).toBe(false);
      expect(adapter.signal({ pid }, signal)).toBe("gone");
    },
  );

  it("reads what a process writes, once it has exited", async () => {
    adapter = await create();

    const child = await adapter.spawnReading({
      command: process.execPath,
      args: WRITES_READY,
      cwd: tmpdir(),
      env: {},
      maxBytes: 1024,
    });
    spawned.push(child.pid);

    await expect(child.exited).resolves.toEqual({
      code: 0,
      signal: null,
      error: null,
    });
    await expect(child.output).resolves.toBe("ready");
  });

  it("captures both streams as bytes and the exit code of a process that fails", async () => {
    adapter = await create();

    const told: Uint8Array[] = [];
    const child = await adapter.spawnCapturing({
      command: process.execPath,
      args: FAILS_ON_STDERR,
      cwd: tmpdir(),
      env: {},
      maxBytes: 1024,
      onStderr: (bytes) => told.push(bytes),
    });
    spawned.push(child.pid);

    await expect(child.exited).resolves.toEqual({
      code: 3,
      signal: null,
      error: null,
    });
    const output = await child.output;
    expect({
      output: new TextDecoder().decode(output.output),
      stderr: new TextDecoder().decode(output.stderr),
      truncated: output.truncated,
    }).toEqual({ output: "out", stderr: "fatal: no", truncated: false });
    expect(new TextDecoder().decode(Buffer.concat(told))).toBe("fatal: no");
  });

  it("hands its input to a process whose output it captures, then ends that input", async () => {
    adapter = await create();

    const child = await adapter.spawnCapturing({
      command: process.execPath,
      args: ECHOES_ITS_INPUT,
      cwd: tmpdir(),
      env: {},
      maxBytes: 1024,
      input: new TextEncoder().encode("abc"),
    });
    spawned.push(child.pid);

    await expect(child.exited).resolves.toMatchObject({ code: 0 });
    const output = await child.output;
    expect(new TextDecoder().decode(output.output)).toBe("got abc");
  });

  it("keeps the first bytes of a stream past the cap, and says it cut it", async () => {
    adapter = await create();

    const child = await adapter.spawnCapturing({
      command: process.execPath,
      args: ERRS_TOO_MUCH,
      cwd: tmpdir(),
      env: {},
      maxBytes: 10,
    });
    spawned.push(child.pid);

    const output = await child.output;
    expect({
      output: output.output.length,
      stderr: new TextDecoder().decode(output.stderr),
      truncated: output.truncated,
    }).toEqual({ output: 0, stderr: "eeeeeeeeee", truncated: true });
  });

  it("keeps only the first bytes of a long output", async () => {
    adapter = await create();

    const child = await adapter.spawnReading({
      command: process.execPath,
      args: WRITES_TOO_MUCH,
      cwd: tmpdir(),
      env: {},
      maxBytes: 10,
    });
    spawned.push(child.pid);

    await expect(child.output).resolves.toBe("xxxxxxxxxx");
  });

  it("starts a reading process alone in its group, and ends its output when it is killed", async () => {
    adapter = await create();
    const child = await adapter.spawnReading({
      command: process.execPath,
      args: ["-e", "setTimeout(() => {}, 30000)"],
      cwd: tmpdir(),
      env: {},
      maxBytes: 1024,
    });
    spawned.push(child.pid);
    const rows = await adapter.readTable();
    expect(rows.find((row) => row.pid === child.pid)?.pgid).toBe(child.pid);

    adapter.signal({ pgid: child.pid }, "SIGKILL");

    await expect(child.exited).resolves.toMatchObject({ signal: "SIGKILL" });
    await expect(child.output).resolves.toBe("");
  });

  it("follows both streams in the order they arrive, up to the last line written before a failing exit", async () => {
    adapter = await create();
    const pieces: OutputPiece[] = [];

    const child = await adapter.spawnFollowing({
      command: process.execPath,
      args: WRITES_IN_TURN,
      cwd: tmpdir(),
      env: {},
      onOutput: (piece) => pieces.push(piece),
    });
    spawned.push(child.pid);

    await expect(child.exited).resolves.toEqual({
      code: 3,
      signal: null,
      error: null,
    });
    expect(inTurn(pieces)).toEqual(IN_TURN);
  });

  it("hands its input to a followed process, then ends that input", async () => {
    adapter = await create();
    const pieces: OutputPiece[] = [];

    const child = await adapter.spawnFollowing({
      command: process.execPath,
      args: ECHOES_ITS_INPUT,
      cwd: tmpdir(),
      env: {},
      input: '{"inputs":{}}',
      onOutput: (piece) => pieces.push(piece),
    });
    spawned.push(child.pid);

    await expect(child.exited).resolves.toMatchObject({ code: 0 });
    expect(byStream(pieces).out).toBe('got {"inputs":{}}');
  });

  it("ends a followed process at its exit, even when a child it left keeps its streams open", async () => {
    adapter = await create();
    const pieces: OutputPiece[] = [];

    const child = await adapter.spawnFollowing({
      command: process.execPath,
      args: LEAVES_A_CHILD,
      cwd: tmpdir(),
      env: {},
      onOutput: (piece) => pieces.push(piece),
    });
    spawned.push(child.pid);

    await expect(child.exited).resolves.toEqual({
      code: 0,
      signal: null,
      error: null,
    });
    expect(inTurn(pieces)).toEqual([{ stream: "out", text: "parent\n" }]);
  });

  it("hands what its caller writes to a dialogue, follows both streams, and lets it exit once its input ends", async () => {
    adapter = await create();
    const pieces: OutputPiece[] = [];

    const child = await adapter.spawnDialogue({
      command: process.execPath,
      args: ANSWERS_EACH_LINE,
      cwd: tmpdir(),
      env: {},
      onOutput: (piece) => pieces.push(piece),
    });
    spawned.push(child.pid);
    child.write("one\n");
    await vi.waitFor(() => {
      expect(byStream(pieces).out).toBe("heard one\n");
    });
    child.write("two\n");
    child.end();

    await expect(child.exited).resolves.toEqual({
      code: 4,
      signal: null,
      error: null,
    });
    expect(byStream(pieces)).toEqual({
      out: "heard one\nheard two\n",
      err: "noted one\nnoted two\n",
    });
    expect(() => {
      child.write("late\n");
    }).not.toThrow();
  });

  it("starts a dialogue alone in its group, and leaves it running past the end of its input when it does not exit", async () => {
    adapter = await create();
    const child = await adapter.spawnDialogue({
      command: process.execPath,
      args: IGNORES_ITS_INPUT,
      cwd: tmpdir(),
      env: {},
      onOutput: () => {},
    });
    spawned.push(child.pid);

    child.end();
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });

    const rows = await adapter.readTable();
    expect(rows.find((row) => row.pid === child.pid)?.pgid).toBe(child.pid);
    adapter.signal({ pgid: child.pid }, "SIGKILL");
    await expect(child.exited).resolves.toMatchObject({ signal: "SIGKILL" });
  });

  it("tells a directory that exists from a missing path and from a file", async () => {
    adapter = await create();

    await expect(adapter.isDirectory(tmpdir())).resolves.toBe(true);
    await expect(adapter.isDirectory(MISSING_DIRECTORY)).resolves.toBe(false);
    await expect(adapter.isDirectory(process.execPath)).resolves.toBe(false);
  });

  it("answers the present second, on the clock process start times are read on", async () => {
    adapter = await create();
    const before = Math.floor(Date.now() / 1000);

    const now = adapter.nowSeconds();

    expect(Number.isInteger(now)).toBe(true);
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    expect(now).toBeGreaterThan(adapter.bootTimeSeconds());
  });

  it("reports a missing pid or group as gone", async () => {
    adapter = await create();

    expect(adapter.signal({ pid: MISSING_PID }, "SIGTERM")).toBe("gone");
    expect(adapter.signal({ pgid: MISSING_PID }, "SIGKILL")).toBe("gone");
  });
});
