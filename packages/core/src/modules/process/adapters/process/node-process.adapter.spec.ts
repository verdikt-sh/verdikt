import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import { NodeProcessAdapter } from "@repo/core/modules/process/adapters/process/node-process.adapter";
import { ProcfsProcessTableClient } from "@repo/core/modules/process/adapters/process/procfs-process-table.client";
import { SysctlProcessTableClient } from "@repo/core/modules/process/adapters/process/sysctl-process-table.client";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { hostPlatform } from "@repo/core/test-utils/platform-testing";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

const LONGER_THAN_THE_DRAIN_MS = 200;
const WRITTEN_WAIT_MS = 15_000;

function busyUntilWritten(path: string): void {
  const deadline = performance.now() + WRITTEN_WAIT_MS;
  while (!existsSync(path)) {
    if (performance.now() > deadline) {
      throw new Error(`nothing wrote ${path} in time`);
    }
  }
}

describe("NodeProcessAdapter", () => {
  let directory: string;
  const adapter = new NodeProcessAdapter(
    new FakeLoggerAdapter(),
    hostPlatform(),
  );

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "verdikt-node-process-"));
    appendFileSync(join(directory, "env"), "");
    vi.stubEnv("ELECTRON_RUN_AS_NODE", "1");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(directory, { recursive: true, force: true });
  });

  it("starts in its own group, without ELECTRON_RUN_AS_NODE, with the given env", async () => {
    const out = join(directory, "env");
    const { pid, exited } = await adapter.spawn({
      command: process.execPath,
      args: [
        "-e",
        `require("node:fs").writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.env)); setTimeout(() => {}, 1000)`,
      ],
      cwd: directory,
      env: { VERDIKT_SPEC: "yes" },
    });

    await vi.waitFor(() => {
      expect(readFileSync(out, "utf8")).toContain("VERDIKT_SPEC");
    });
    const env: unknown = JSON.parse(readFileSync(out, "utf8"));
    const rows = await adapter.readTable();

    expect(Reflect.get(Object(env), "ELECTRON_RUN_AS_NODE")).toBeUndefined();
    expect(rows.find((row) => row.pid === pid)?.pgid).toBe(pid);

    expect(adapter.signal({ pgid: pid }, "SIGKILL")).toBe("sent");
    await expect(exited).resolves.toMatchObject({ signal: "SIGKILL" });
    expect(adapter.signal({ pid }, "SIGKILL")).toBe("gone");
  });

  it("rejects when the command cannot start", async () => {
    await expect(
      adapter.spawn({
        command: join(directory, "missing"),
        args: [],
        cwd: directory,
        env: {},
      }),
    ).rejects.toThrow("ENOENT");
  });

  it("reports a denied signal, not a dead process", () => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("EPERM"), { code: "EPERM" });
    });

    expect(adapter.signal({ pid: 2 }, "SIGTERM")).toBe("denied");
    expect(kill).toHaveBeenCalledWith(2, "SIGTERM");
  });

  it.each([
    { platform: "darwin", table: SysctlProcessTableClient },
    { platform: "linux", table: ProcfsProcessTableClient },
  ] as const)(
    "falls back to ps and says so when the native table of $platform cannot load",
    async ({ platform, table }) => {
      const load = vi
        .spyOn(table.prototype, "load")
        .mockRejectedValue(new Error("not here"));
      const logger = new FakeLoggerAdapter();
      const degraded = new NodeProcessAdapter(logger, platform);

      await degraded.onModuleInit();
      const rows = await degraded.readTable();

      expect(load).toHaveBeenCalledOnce();
      expect(logger.entries).toMatchObject([
        {
          level: "warn",
          message: "process table falls back to ps",
          fields: { reason: "not here" },
        },
      ]);
      expect(rows.some((row) => row.pid === process.pid)).toBe(true);
    },
  );

  it("hands over what was written before the end of a followed process, even when the host was too busy to read it", async () => {
    const asked = join(directory, "asked");
    const written = join(directory, "written");
    const pieces: string[] = [];
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { exited } = await adapter.spawnFollowing({
      command: "/bin/sh",
      args: [
        "-c",
        `(while [ ! -e "$ASKED" ]; do sleep 0.01; done; echo last; : > "$WRITTEN") & exit 3`,
      ],
      cwd: directory,
      env: {
        PATH: process.env.PATH ?? "",
        ASKED: asked,
        WRITTEN: written,
      },
      onOutput: (piece) => pieces.push(new TextDecoder().decode(piece.bytes)),
    });
    while (vi.getTimerCount() === 0) {
      await eventLoopTurn();
    }
    writeFileSync(asked, "");
    busyUntilWritten(written);
    vi.advanceTimersByTime(LONGER_THAN_THE_DRAIN_MS);

    await expect(exited).resolves.toMatchObject({ code: 3 });
    expect(pieces.join("")).toBe("last\n");
  });

  it("keeps reading after a followed process ends, so a child it left can still write", async () => {
    const marker = join(directory, "child-done");
    const child = [
      "const later = (ms) => new Promise((done) => setTimeout(done, ms));",
      "(async () => {",
      "for (let i = 0; i < 40; i += 1) { process.stdout.write('x'.repeat(20000) + '\\n'); await later(10); }",
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'done');`,
      "})();",
    ].join(" ");
    const pieces: string[] = [];
    const { pid, exited } = await adapter.spawnFollowing({
      command: process.execPath,
      args: [
        "-e",
        `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'inherit' }).unref(); process.stdout.write('parent\\n');`,
      ],
      cwd: directory,
      env: {},
      onOutput: (piece) => pieces.push(new TextDecoder().decode(piece.bytes)),
    });

    await expect(exited).resolves.toMatchObject({ code: 0 });
    const followed = pieces.length;
    await vi.waitFor(
      () => {
        expect(readFileSync(marker, "utf8")).toBe("done");
      },
      { timeout: 10_000 },
    );
    expect(pieces).toHaveLength(followed);
    adapter.signal({ pgid: pid }, "SIGKILL");
  });
});
