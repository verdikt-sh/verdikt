import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Page, expect, test } from "@playwright/test";
import {
  alive,
  registeredPids,
  reportedAgents,
} from "@repo/host/test/process-probe";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import {
  type FakeClaudeMode,
  fakeClaudeEnv,
  failedLater,
  floodWritten,
  installFakeClaude,
  laterWritten,
  linesWritten,
} from "./fake-claude.js";
import { MACOS_TAG, PACKAGED_TAG, TIMING_TAG, withApp } from "./launch-app.js";
import { lastPid, numberField, pidsSaying, waitForLine } from "./log-files.js";
import { heading } from "./new-task-screen.js";
import { withPageAfterCrash } from "./renderer-crash.js";
import {
  acknowledgeFlood,
  attachProbedTerminal,
  closeTerminal,
  echoLatencies,
  HEAVY_SQL,
  installTerminalProbe,
  interrupt,
  openFlood,
  openInterruptible,
  openProbedTerminal,
  percentile99,
  pingHost,
  readFlood,
  readInterrupt,
  readTerminal,
  refusalToOpen,
  setTerminalVisible,
  typeInto,
} from "./terminal-probe.js";

const REAL_AGENT = process.env.VERDIKT_TEST_REAL_AGENT === "1";
const GONE_TIMEOUT_MS = 10_000;
const NO_LOSS_MS = 500;
const REAL_CLAUDE_TIMEOUT_MS = 30_000;
const GRACE_MS = 10_000;
const PTY_SILENCE_MS = 6000;
const SILENCE_WARNING_WITHIN_MS = 15_000;
const WITHIN_GRACE_MS = 5000;
const WRITTEN_WHILE_AWAY_MS = 1500;
const FAILS_WHILE_AWAY_MS = 2500;
const ESCAPE_SEQUENCE =
  // oxlint-disable-next-line eslint/no-control-regex -- this regex strips terminal escape sequences, which start with control characters
  /\u001b(\[[0-9;?>]*[ -/]*[@-~]|\][^\u0007]*\u0007|[78])/g;

const TERMINAL_LIMIT = 64;
const KIB = 1024;
const HIDDEN_LINES = 1000;
const KEYSTROKES = 100;
const BUSY_HOST_MS = 100;
const PINGS = 10;
const PING_GAP_MS = 120;
const MIB = 1_048_576;
const IN_FLIGHT_WINDOW = 131_072;
const PAUSE_ABOVE = 100_000;
const TAIL_RECORDS = 16;
const HELD_FLOOD = 4 * MIB;
const ACKNOWLEDGED_FLOOD = 50 * MIB;
const FLOOD_RECORD_CHARS = 32;
const FLOOD_WRITE_CHARS = 2048 * FLOOD_RECORD_CHARS;
const STALL_CHECK_MS = 500;
const FLOOD_TIMEOUT_MS = 60_000;
const BACKGROUND_FLOOD = 1024 * MIB;
const PRINTING_BEFORE_CTRL_C_MS = 1000;
const CTRL_C_STOPS_MS = 250;
const SLOW_PAGE_CHARS_PER_MS = 3000;
async function expectEcho(page: Page, terminalId: string, typed: string) {
  await typeInto(page, terminalId, `${typed}\r`);
  await expect
    .poll(async () => (await readTerminal(page, terminalId)).output)
    .toContain(`echo:${typed}`);
}

function screenText(output: string): string {
  return output.replaceAll(ESCAPE_SEQUENCE, "").replaceAll(/\s/g, "");
}

async function ready(page: Page): Promise<void> {
  await expect(heading(page)).toBeVisible();
  await installTerminalProbe(page, test.info().outputPath("probe"));
}

function fakeClaude(mode: FakeClaudeMode): {
  stateFile: string;
  env: Record<string, string>;
} {
  const directory = test.info().outputPath("fake-claude");
  mkdirSync(directory, { recursive: true });
  const stateFile = test.info().outputPath("fake-claude", "agents.ndjson");
  return {
    stateFile,
    env: fakeClaudeEnv(installFakeClaude(directory, stateFile), mode),
  };
}

function ptyPids(stateFile: string): number[] {
  return reportedAgents(stateFile)
    .filter((entry) => entry.name === "pty")
    .map((entry) => entry.pid);
}

function rssMiB(pid: number): number {
  const kib = Number(
    execFileSync("ps", ["-o", "rss=", "-p", String(pid)], {
      encoding: "utf8",
    }).trim(),
  );
  return Math.round(kib / KIB);
}

function ptyPid(stateFile: string): number {
  const reported = reportedAgents(stateFile).findLast(
    (entry) => entry.name === "pty",
  );
  if (reported === undefined) {
    throw new Error("the fake claude never reported its pid");
  }
  return reported.pid;
}

test.describe("a terminal", () => {
  test.skip(REAL_AGENT, "runs on the fake claude only");

  test(
    "runs claude in a pty on its own port, and close reaps it with an exit frame",
    { tag: PACKAGED_TAG },
    async () => {
      const { stateFile, env } = fakeClaude("echo");
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          const page = await app.firstWindow();
          await ready(page);

          const terminalId = await openProbedTerminal(page);
          await typeInto(page, terminalId, "hello\r");

          await expect
            .poll(async () => (await readTerminal(page, terminalId)).output)
            .toContain("echo:hello");
          const pid = ptyPid(stateFile);
          expect(alive([pid])).toEqual([pid]);

          await closeTerminal(page, terminalId);

          await expect
            .poll(() => alive([pid]), { timeout: GONE_TIMEOUT_MS })
            .toEqual([]);
          await expect
            .poll(async () => (await readTerminal(page, terminalId)).exit)
            .not.toBeNull();
        },
        { env: env },
      );
    },
  );

  test("tells the page the program's exit, and not a loss", async () => {
    const { env } = fakeClaude("exit-after");
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await ready(page);

        const terminalId = await openProbedTerminal(page);

        await expect
          .poll(async () => (await readTerminal(page, terminalId)).exit)
          .toEqual({ code: 3, signal: null });
        await page.waitForTimeout(NO_LOSS_MS);
        expect(await readTerminal(page, terminalId)).toMatchObject({
          output: expect.stringContaining("fake claude exit-after"),
          lost: false,
        });
      },
      { env: env },
    );
  });
});

test.describe("a terminal's output", () => {
  test.skip(REAL_AGENT, "runs on the fake claude only");

  test(
    "stops the program once more than 100,000 chars wait beyond the 131,072 the page has not acknowledged, and loses nothing once it does",
    { tag: PACKAGED_TAG },
    async () => {
      const { stateFile, env } = fakeClaude({ flood: HELD_FLOOD });
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          const page = await app.firstWindow();
          await ready(page);

          const terminalId = await openFlood(page, false);

          await expect
            .poll(async () => (await readFlood(page, terminalId)).received)
            .toBe(IN_FLIGHT_WINDOW);
          let previous = -1;
          await expect
            .poll(
              () => {
                const written = floodWritten(stateFile);
                const stalled = written === previous;
                previous = written;
                return stalled;
              },
              { intervals: [STALL_CHECK_MS] },
            )
            .toBe(true);
          expect(previous).toBeGreaterThan(
            IN_FLIGHT_WINDOW + PAUSE_ABOVE - FLOOD_WRITE_CHARS,
          );
          expect(previous).toBeLessThan(MIB);
          expect((await readFlood(page, terminalId)).received).toBe(
            IN_FLIGHT_WINDOW,
          );

          await acknowledgeFlood(page, terminalId);

          await expect
            .poll(async () => readFlood(page, terminalId))
            .toMatchObject({
              received: HELD_FLOOD,
              records: HELD_FLOOD / FLOOD_RECORD_CHARS,
              broken: null,
            });
          await expect.poll(() => floodWritten(stateFile)).toBe(HELD_FLOOD);
          await closeTerminal(page, terminalId);
        },
        { env: env },
      );
    },
  );

  test("keeps what a paused program printed before it exited, and sends the exit frame after it", async () => {
    const burst = IN_FLIGHT_WINDOW + PAUSE_ABOVE + FLOOD_RECORD_CHARS;
    const total = burst + TAIL_RECORDS * FLOOD_RECORD_CHARS;
    const { stateFile, env } = fakeClaude({
      burst,
      tail: TAIL_RECORDS * FLOOD_RECORD_CHARS,
    });
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await ready(page);

        const terminalId = await openFlood(page, false);

        await expect
          .poll(async () => (await readFlood(page, terminalId)).received)
          .toBe(IN_FLIGHT_WINDOW);
        await expect.poll(() => floodWritten(stateFile)).toBe(total);
        const agent = ptyPid(stateFile);
        await expect
          .poll(() => alive([agent]), { timeout: GONE_TIMEOUT_MS })
          .toEqual([]);
        await page.waitForTimeout(NO_LOSS_MS);
        expect(await readFlood(page, terminalId)).toMatchObject({
          received: IN_FLIGHT_WINDOW,
          exit: null,
        });

        await acknowledgeFlood(page, terminalId);

        await expect
          .poll(async () => readFlood(page, terminalId))
          .toEqual({
            received: total,
            records: total / FLOOD_RECORD_CHARS,
            broken: null,
            exit: { code: 3, signal: null },
            receivedAtExit: total,
          });
      },
      { env: env },
    );
  });

  for (const { page: reader, parseCharsPerMs } of [
    { page: "a page that keeps up", parseCharsPerMs: null },
    {
      page: "a page slower than the program",
      parseCharsPerMs: SLOW_PAGE_CHARS_PER_MS,
    },
  ]) {
    test(
      `stops scrolling on ${reader} soon after Ctrl-C under endless output`,
      { tag: PACKAGED_TAG },
      async () => {
        const { env } = fakeClaude("echo");
        await withApp(
          test.info().outputPath("user-data"),
          async (app) => {
            const page = await app.firstWindow();
            await ready(page);
            const terminalId = await openInterruptible(page, parseCharsPerMs);
            await typeInto(page, terminalId, "yes\r");
            await expect
              .poll(
                async () => (await readInterrupt(page, terminalId)).received,
              )
              .toBeGreaterThan(MIB);
            await page.waitForTimeout(PRINTING_BEFORE_CTRL_C_MS);

            await interrupt(page, terminalId);

            await expect
              .poll(
                async () =>
                  (await readInterrupt(page, terminalId)).stoppedAfterMs,
              )
              .not.toBeNull();
            await page.waitForTimeout(NO_LOSS_MS);
            const { stoppedAfterMs, charsAfterInterrupt, afterStop } =
              await readInterrupt(page, terminalId);
            process.stdout.write(
              `Ctrl-C on ${reader}: output stopped after ${String(Math.round(stoppedAfterMs ?? 0))} ms and ${String(charsAfterInterrupt)} chars\n`,
            );
            expect(afterStop).not.toContain("y");
            expect(stoppedAfterMs).toBeLessThan(CTRL_C_STOPS_MS);
            expect(charsAfterInterrupt).toBeLessThan(
              2 * (IN_FLIGHT_WINDOW + PAUSE_ABOVE),
            );
            await closeTerminal(page, terminalId);
          },
          { env: env },
        );
      },
    );
  }

  test(
    "carries 50 MiB to a page that acknowledges, in order and whole",
    { tag: PACKAGED_TAG },
    async () => {
      test.setTimeout(FLOOD_TIMEOUT_MS * 2);
      const { stateFile, env } = fakeClaude({ flood: ACKNOWLEDGED_FLOOD });
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          const page = await app.firstWindow();
          await ready(page);

          const terminalId = await openFlood(page, true);

          await expect
            .poll(async () => readFlood(page, terminalId), {
              timeout: FLOOD_TIMEOUT_MS,
            })
            .toMatchObject({
              received: ACKNOWLEDGED_FLOOD,
              records: ACKNOWLEDGED_FLOOD / FLOOD_RECORD_CHARS,
              broken: null,
            });
          await expect
            .poll(() => floodWritten(stateFile))
            .toBe(ACKNOWLEDGED_FLOOD);
          await closeTerminal(page, terminalId);
        },
        { env: env },
      );
    },
  );
});

test.describe("a hidden terminal", () => {
  test.skip(REAL_AGENT, "runs on the fake claude only");

  test(
    "sends the page nothing, then answers a show with the screen it kept, and the live output after it",
    { tag: PACKAGED_TAG },
    async () => {
      const { stateFile, env } = fakeClaude("echo");
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          const page = await app.firstWindow();
          await ready(page);
          const terminalId = await openProbedTerminal(page);
          await expectEcho(page, terminalId, "before");

          await setTerminalVisible(page, terminalId, false);
          await typeInto(page, terminalId, `lines ${String(HIDDEN_LINES)}\r`);
          await expect.poll(() => linesWritten(stateFile)).toBe(HIDDEN_LINES);
          await page.waitForTimeout(NO_LOSS_MS);
          const hidden = await readTerminal(page, terminalId);
          expect(hidden.output).not.toContain("line 000001");
          expect(hidden.snapshots).toEqual([]);

          await setTerminalVisible(page, terminalId, true);

          await expect
            .poll(async () => (await readTerminal(page, terminalId)).snapshots)
            .toHaveLength(1);
          const [snapshot = ""] = (await readTerminal(page, terminalId))
            .snapshots;
          expect(screenText(snapshot)).toContain("echo:before");
          expect(screenText(snapshot)).toContain(
            `line${String(HIDDEN_LINES).padStart(6, "0")}`,
          );
          await expectEcho(page, terminalId, "after");
          await closeTerminal(page, terminalId);
        },
        { env: env },
      );
    },
  );
});

test.describe("a terminal whose page went away", () => {
  test.skip(REAL_AGENT, "runs on the fake claude only");

  test(
    "comes back after a reload by attach, with what the program printed meanwhile",
    { tag: PACKAGED_TAG },
    async () => {
      const { stateFile, env } = fakeClaude("echo");
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          const page = await app.firstWindow();
          await ready(page);
          const terminalId = await openProbedTerminal(page);
          await expectEcho(page, terminalId, "before");
          const agent = ptyPid(stateFile);
          await typeInto(
            page,
            terminalId,
            `later ${String(WRITTEN_WHILE_AWAY_MS)} away\r`,
          );

          await page.reload();
          await ready(page);
          await expect.poll(() => laterWritten(stateFile)).toBe(true);
          expect(await attachProbedTerminal(page, terminalId)).toBeNull();

          await expect
            .poll(async () => (await readTerminal(page, terminalId)).snapshots)
            .toHaveLength(1);
          const [snapshot = ""] = (await readTerminal(page, terminalId))
            .snapshots;
          expect(screenText(snapshot)).toContain("echo:before");
          expect(screenText(snapshot)).toContain("later:away");
          await expectEcho(page, terminalId, "after");
          expect(alive([agent])).toEqual([agent]);
          await closeTerminal(page, terminalId);
          await expect
            .poll(() => alive([agent]), { timeout: GONE_TIMEOUT_MS })
            .toEqual([]);
        },
        { env: env },
      );
    },
  );

  test("keeps its program through a renderer crash, for the page main reloads", async () => {
    const { stateFile, env } = fakeClaude("echo");
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await ready(page);
        const terminalId = await openProbedTerminal(page);
        await expectEcho(page, terminalId, "before");
        const agent = ptyPid(stateFile);

        await withPageAfterCrash(app, async (reloaded) => {
          await ready(reloaded);
          expect(await attachProbedTerminal(reloaded, terminalId)).toBeNull();

          await expect
            .poll(async () =>
              (await readTerminal(reloaded, terminalId)).snapshots.join(""),
            )
            .toContain("echo:before");
          await expectEcho(reloaded, terminalId, "after");
          expect(ptyPid(stateFile)).toBe(agent);
          expect(alive([agent])).toEqual([agent]);
          await closeTerminal(reloaded, terminalId);
        });
        await expect
          .poll(() => alive([agent]), { timeout: GONE_TIMEOUT_MS })
          .toEqual([]);
      },
      { env: env },
    );
  });

  test("gives once the final screen and the exit of a program that ended while its page was away", async () => {
    const { stateFile, env } = fakeClaude("echo");
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await ready(page);
        const terminalId = await openProbedTerminal(page);
        await expectEcho(page, terminalId, "before");
        const agent = ptyPid(stateFile);
        await typeInto(
          page,
          terminalId,
          `fail-later ${String(FAILS_WHILE_AWAY_MS)}\r`,
        );

        await page.reload();
        await ready(page);
        await expect
          .poll(() => alive([agent]), { timeout: GONE_TIMEOUT_MS })
          .toEqual([]);
        expect(failedLater(stateFile)).toBe(true);
        expect(await attachProbedTerminal(page, terminalId)).toBeNull();

        await expect
          .poll(async () => (await readTerminal(page, terminalId)).exit)
          .toEqual({ code: 3, signal: null });
        const { snapshots, lost } = await readTerminal(page, terminalId);
        expect(lost).toBe(false);
        expect(snapshots).toHaveLength(1);
        expect(screenText(snapshots.join(""))).toContain("echo:before");
        expect(screenText(snapshots.join(""))).toContain("exiting");
        expect(await attachProbedTerminal(page, terminalId)).toBe(
          "TERMINAL.GONE",
        );
      },
      { env: env },
    );
  });

  test("reaps the program of a page that never attaches, once the grace period is over", async () => {
    test.setTimeout(GRACE_MS * 4);
    const { stateFile, env } = fakeClaude("echo");
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await ready(page);
        const terminalId = await openProbedTerminal(page);
        await expectEcho(page, terminalId, "before");
        const agent = ptyPid(stateFile);

        await page.reload();
        await ready(page);
        await page.waitForTimeout(WITHIN_GRACE_MS);
        expect(alive([agent])).toEqual([agent]);

        await expect
          .poll(() => alive([agent]), { timeout: GRACE_MS })
          .toEqual([]);
      },
      { env: env },
    );
  });

  test(
    "reaps the program at once when the window closes, and the app stays",
    { tag: MACOS_TAG },
    async () => {
      test.skip(process.platform !== "darwin", "only macOS keeps the app");
      const { stateFile, env } = fakeClaude("echo");
      const userData = test.info().outputPath("user-data");
      await withApp(
        userData,
        async (app) => {
          const page = await app.firstWindow();
          await ready(page);
          const terminalId = await openProbedTerminal(page);
          await expectEcho(page, terminalId, "before");
          const agent = ptyPid(stateFile);
          const host = lastPid(userData, "host ready");

          await app.evaluate(({ BrowserWindow }) => {
            BrowserWindow.getAllWindows()[0]?.close();
          });

          await expect
            .poll(() => alive([agent]), { timeout: WITHIN_GRACE_MS })
            .toEqual([]);
          expect(alive([host])).toEqual([host]);
        },
        { env: env },
      );
    },
  );
});

test.describe("the pty process", () => {
  test.skip(REAL_AGENT, "runs on the fake claude only");

  test(
    "records the echo while the host runs heavy SQL",
    { tag: [PACKAGED_TAG, TIMING_TAG] },
    async () => {
      const { env } = fakeClaude("echo");
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          const page = await app.firstWindow();
          await ready(page);
          const terminalId = await openProbedTerminal(page);
          await expectEcho(page, terminalId, "warm");

          const latencies = await echoLatencies(page, terminalId, KEYSTROKES);
          const pings: number[] = [];
          for (let ping = 0; ping < PINGS; ping += 1) {
            pings.push(await pingHost(page));
            await page.waitForTimeout(PING_GAP_MS);
          }

          recordPerfFigure({
            name: "Terminal echo while the host runs heavy SQL (p99)",
            value: percentile99(latencies),
          });
          expect(latencies).toHaveLength(KEYSTROKES);
          expect(percentile99(latencies)).toBeGreaterThan(0);
          expect(percentile99(latencies)).toBeLessThan(
            Number.POSITIVE_INFINITY,
          );
          expect(Math.max(...pings)).toBeGreaterThan(BUSY_HOST_MS);
        },
        { env: { ...env, VERDIKT_TEST_AGENTS: JSON.stringify([HEAVY_SQL]) } },
      );
    },
  );

  test(
    "records the echo of a shown terminal while another shown terminal floods",
    { tag: TIMING_TAG },
    async () => {
      const { stateFile, env } = fakeClaude("echo");
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          const page = await app.firstWindow();
          await ready(page);
          const typed = await openProbedTerminal(page);
          await expectEcho(page, typed, "warm");
          const flooding = await openFlood(page, true);
          await typeInto(page, flooding, `flood ${String(BACKGROUND_FLOOD)}\r`);
          await expect
            .poll(async () => (await readFlood(page, flooding)).received)
            .toBeGreaterThan(MIB);
          const before = (await readFlood(page, flooding)).received;

          const latencies = await echoLatencies(page, typed, KEYSTROKES);

          const after = (await readFlood(page, flooding)).received;
          const sorted = latencies.toSorted((a, b) => a - b);
          process.stdout.write(
            `echo under a shown flood: p50 ${String(sorted[Math.floor(sorted.length / 2)])} ms, p99 ${String(percentile99(latencies))} ms, max ${String(sorted.at(-1))} ms, ${String(after - before)} chars flooded meanwhile\n`,
          );
          recordPerfFigure({
            name: "Terminal echo while another shown terminal floods (p99)",
            value: percentile99(latencies),
          });
          expect(after).toBeGreaterThan(before + MIB);
          expect(floodWritten(stateFile)).toBeLessThan(BACKGROUND_FLOOD);
          expect(percentile99(latencies)).toBeGreaterThan(0);
          expect(percentile99(latencies)).toBeLessThan(
            Number.POSITIVE_INFINITY,
          );
          await closeTerminal(page, flooding);
          await closeTerminal(page, typed);
        },
        { env: env },
      );
    },
  );

  test("dies alone: its terminals are lost and reaped, and it comes back", async () => {
    const { stateFile, env } = fakeClaude("echo");
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await ready(page);
        const before = await openProbedTerminal(page);
        await expectEcho(page, before, "before");
        const agent = ptyPid(stateFile);
        const ptyProcess = lastPid(userData, "pty process ready");
        const host = lastPid(userData, "host ready");

        process.kill(ptyProcess, "SIGKILL");

        await expect
          .poll(async () => (await readTerminal(page, before)).lost)
          .toBe(true);
        await expect
          .poll(() => alive([ptyProcess, agent]), { timeout: GONE_TIMEOUT_MS })
          .toEqual([]);
        await expect
          .poll(() => pidsSaying(userData, "pty process ready"), {
            timeout: GONE_TIMEOUT_MS,
          })
          .toHaveLength(2);
        const after = await openProbedTerminal(page);
        await expectEcho(page, after, "after");
        expect(alive([host])).toEqual([host]);
        await closeTerminal(page, after);
      },
      { env: env },
    );
  });

  test(
    "frozen, is reported unresponsive, then recovered, and its terminal echoes again",
    { tag: TIMING_TAG },
    async () => {
      const { env } = fakeClaude("echo");
      const userData = test.info().outputPath("user-data");
      const logs = join(userData, "logs");
      await withApp(
        userData,
        async (app) => {
          const page = await app.firstWindow();
          await ready(page);
          const terminalId = await openProbedTerminal(page);
          await expectEcho(page, terminalId, "before");
          const ptyProcess = lastPid(userData, "pty process ready");

          process.kill(ptyProcess, "SIGSTOP");
          try {
            const unresponsive = await waitForLine(logs, {
              file: "host.log",
              match: (line) => line.msg === "pty process unresponsive",
              timeout: SILENCE_WARNING_WITHIN_MS,
            });
            expect(unresponsive).toMatchObject({
              level: "warn",
              service: "host",
              running: 1,
            });
            expect(
              numberField(unresponsive, "silentMs"),
            ).toBeGreaterThanOrEqual(PTY_SILENCE_MS);
          } finally {
            process.kill(ptyProcess, "SIGCONT");
          }

          const recovered = await waitForLine(logs, {
            file: "host.log",
            match: (line) => line.msg === "pty process responsive again",
          });
          expect(numberField(recovered, "silentMs")).toBeGreaterThanOrEqual(
            PTY_SILENCE_MS,
          );
          expect(alive([ptyProcess])).toEqual([ptyProcess]);
          await expectEcho(page, terminalId, "after");
          await closeTerminal(page, terminalId);
        },
        { env: env },
      );
    },
  );

  test("goes with the host, with its terminals, and both come back", async () => {
    const { stateFile, env } = fakeClaude("echo");
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await ready(page);
        const before = await openProbedTerminal(page);
        await expectEcho(page, before, "before");
        const agent = ptyPid(stateFile);
        const ptyProcess = lastPid(userData, "pty process ready");
        const host = lastPid(userData, "host ready");

        process.kill(host, "SIGKILL");

        await expect
          .poll(() => alive([host, ptyProcess, agent]), {
            timeout: GONE_TIMEOUT_MS,
          })
          .toEqual([]);
        await expect
          .poll(
            () => [
              pidsSaying(userData, "host ready").length,
              pidsSaying(userData, "pty process ready").length,
            ],
            { timeout: GONE_TIMEOUT_MS },
          )
          .toEqual([2, 2]);
        expect((await readTerminal(page, before)).lost).toBe(true);
        const after = await openProbedTerminal(page);
        await expectEcho(page, after, "after");
        await closeTerminal(page, after);
      },
      { env: env },
    );
  });
});

test.describe("the terminal limit", () => {
  test.skip(REAL_AGENT, "runs on the fake claude only");

  test("refuses the 65th terminal with a known code, and a close frees a place", async () => {
    const { stateFile, env } = fakeClaude("echo");
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await ready(page);
        const startedAt = performance.now();

        const terminalIds = await Promise.all(
          Array.from({ length: TERMINAL_LIMIT }, () =>
            openProbedTerminal(page),
          ),
        );
        await expect
          .poll(() => ptyPids(stateFile).length, { timeout: GONE_TIMEOUT_MS })
          .toBe(TERMINAL_LIMIT);
        const agents = ptyPids(stateFile);
        expect(alive(agents)).toEqual(agents);
        process.stdout.write(
          `${String(TERMINAL_LIMIT)} terminals opened in ${String(Math.round(performance.now() - startedAt))} ms, pty process RSS ${String(rssMiB(lastPid(userData, "pty process ready")))} MiB\n`,
        );

        expect(await refusalToOpen(page)).toBe("TERMINAL.LIMIT_REACHED");
        const [first = "", ...rest] = terminalIds;
        await closeTerminal(page, first);
        await expect
          .poll(() => alive(agents).length, { timeout: GONE_TIMEOUT_MS })
          .toBe(TERMINAL_LIMIT - 1);
        const after = await openProbedTerminal(page);
        await expectEcho(page, after, "after");

        await Promise.all(
          [after, ...rest].map((terminalId) => closeTerminal(page, terminalId)),
        );
        await expect
          .poll(() => alive(ptyPids(stateFile)), { timeout: GONE_TIMEOUT_MS })
          .toEqual([]);
      },
      { env: env },
    );
  });
});

test.describe("a terminal on the real claude", () => {
  test.skip(!REAL_AGENT, "needs VERDIKT_TEST_REAL_AGENT=1");

  test("real claude draws its own folder trust prompt, and close reaps it", async () => {
    const userData = test.info().outputPath("user-data");
    await withApp(userData, async (app) => {
      const page = await app.firstWindow();
      await ready(page);

      const terminalId = await openProbedTerminal(page);

      await expect
        .poll(
          async () => screenText((await readTerminal(page, terminalId)).output),
          { timeout: REAL_CLAUDE_TIMEOUT_MS },
        )
        .toContain("Yes,Itrustthisfolder");
      expect(
        screenText((await readTerminal(page, terminalId)).output),
      ).toContain("No,exit");
      const pids = registeredPids(userData);
      expect(pids).not.toEqual([]);
      expect(alive(pids)).toEqual(pids);

      await closeTerminal(page, terminalId);

      await expect
        .poll(() => alive(pids), { timeout: GONE_TIMEOUT_MS })
        .toEqual([]);
      await expect
        .poll(async () => (await readTerminal(page, terminalId)).exit)
        .not.toBeNull();
    });
  });
});
