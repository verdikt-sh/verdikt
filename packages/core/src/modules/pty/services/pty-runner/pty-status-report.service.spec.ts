import { MessageChannel } from "node:worker_threads";

import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import { FakePtyAdapter } from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { PtyStatusReader } from "@repo/core/modules/pty/services/pty-runner/pty-status-report.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { describe, expect, it, vi } from "vitest";

const PROBE = "\u001B[>0q\u001B[?u\u001B]7501;?\u0007\u001B[c";

const ANSWER_CLAUDE_TOOK =
  "\u001B]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth\u001B\\";

function report(fields: string): string {
  return `\u001B]7501;${fields}\u0007`;
}

describe("PtyStatusReader", () => {
  it("sees the probe claude writes before it asks the device attributes", () => {
    expect(new PtyStatusReader().read(PROBE)).toEqual({
      probed: true,
      reports: [],
    });
  });

  it("reads the state of each report, in order, between other output", () => {
    const read = new PtyStatusReader().read(
      `hello${report("state=working:app=claude-code")}\u001B[2Kworld${report("state=idle:app=claude-code")}`,
    );

    expect(read).toEqual({ probed: false, reports: ["working", "idle"] });
  });

  it("reads a blocked report that carries a kind and a message", () => {
    const read = new PtyStatusReader().read(
      report("state=blocked:app=claude-code:kind=permission:msg=QWxsb3c/"),
    );

    expect(read.reports).toEqual(["blocked"]);
  });

  it("reads a report ended by the string terminator", () => {
    const read = new PtyStatusReader().read(
      "\u001B]7501;state=done:app=claude-code\u001B\\",
    );

    expect(read.reports).toEqual(["done"]);
  });

  it("ignores the report of a subagent and a cleared state", () => {
    const read = new PtyStatusReader().read(
      [
        report("state=working:app=claude-code:id=a1b2:title=RXhwbG9yZQ=="),
        report("state=clear:id=a1b2"),
        report("state=clear"),
        report("state=error:app=claude-code"),
        report("state=sleeping:app=claude-code"),
      ].join(""),
    );

    expect(read).toEqual({ probed: false, reports: [] });
  });

  it("reads a report cut anywhere between two chunks", () => {
    const whole = `a${report("state=idle:app=claude-code")}b`;
    for (let cut = 1; cut < whole.length; cut += 1) {
      const reader = new PtyStatusReader();

      const reports = [
        ...reader.read(whole.slice(0, cut)).reports,
        ...reader.read(whole.slice(cut)).reports,
      ];

      expect(reports, `cut at ${String(cut)}`).toEqual(["idle"]);
    }
  });

  it("reads each probe and report once, in order, wherever a stream of several is cut", () => {
    const stream = `a${report("state=working")}b${report("?")}${report("state=blocked")}c\u001B]7501;state=done\u001B\\d`;
    const cuts = Array.from(stream, (_, index) => index);

    const read = cuts.map((cut) => {
      const reader = new PtyStatusReader();
      const both = [stream.slice(0, cut), stream.slice(cut)].map((chunk) =>
        reader.read(chunk),
      );
      return {
        probes: both.filter(({ probed }) => probed).length,
        reports: both.flatMap(({ reports }) => reports),
      };
    });

    expect(read).toEqual(
      cuts.map(() => ({ probes: 1, reports: ["working", "blocked", "done"] })),
    );
  });

  it("sees a probe cut between two chunks once", () => {
    const reader = new PtyStatusReader();

    expect(reader.read("\u001B]75").probed).toBe(false);
    expect(reader.read("01;?\u0007").probed).toBe(true);
    expect(reader.read("later").probed).toBe(false);
  });

  it("drops a report another escape sequence cuts short", () => {
    const reader = new PtyStatusReader();

    const read = reader.read(
      `\u001B]7501;state=idle\u001B[2K${report("state=done:app=claude-code")}`,
    );

    expect(read.reports).toEqual(["done"]);
  });

  it("gives up on a report that never ends", () => {
    const reader = new PtyStatusReader();

    reader.read(`\u001B]7501;state=idle:msg=${"x".repeat(70_000)}`);
    const read = reader.read(`\u0007${report("state=done")}`);

    expect(read.reports).toEqual(["done"]);
  });

  it("leaves other operating system commands alone", () => {
    const read = new PtyStatusReader().read(
      "\u001B]0;state=idle\u0007\u001B]52;c;Pw==\u0007\u001B]75010;?\u0007",
    );

    expect(read).toEqual({ probed: false, reports: [] });
  });
});

function run(onStatusReport: ((state: string) => void) | undefined) {
  const ptys = new FakePtyAdapter();
  const channel = new MessageChannel();
  const frames: unknown[] = [];
  channel.port1.on("message", (frame: unknown) => {
    frames.push(frame);
  });
  new PtyRunnerService(
    ptys,
    new FakePtyScreenAdapter(),
    new FakeLoggerAdapter(),
  ).run({
    terminalId: "terminal-1",
    terminalPort: channel.port2,
    command: "/bin/cat",
    args: [],
    cwd: "/",
    env: {},
    size: { cols: 80, rows: 24 },
    onPortClosed: () => {},
    onStatusReport,
  });
  const [pty] = ptys.spawned;
  if (pty === undefined) {
    throw new Error("no pty was spawned");
  }
  return { pty, frames, page: channel.port1 };
}

describe("PtyRunnerService, status reports", () => {
  it("answers the probe with the answer the real claude was seen to take, before the page receives the probe", async () => {
    const { pty, frames, page } = run(() => {});

    pty.emit(PROBE);

    expect(pty.written).toEqual([ANSWER_CLAUDE_TOOK]);
    expect(frames).toEqual([]);
    await vi.waitFor(() => {
      expect(frames).toContain(PROBE);
    });
    page.close();
  });

  it("tells the reports it reads and still sends the page every byte", async () => {
    const states: string[] = [];
    const { pty, frames, page } = run((state) => {
      states.push(state);
    });
    const output = `${report("state=working:app=claude-code")}text`;

    pty.emit(output);

    expect(states).toEqual(["working"]);
    await vi.waitFor(() => {
      expect(frames).toContain(output);
    });
    page.close();
  });

  it("answers no probe of a pty that follows no status report", async () => {
    const { pty, frames, page } = run(undefined);

    pty.emit(PROBE);

    await vi.waitFor(() => {
      expect(frames).toContain(PROBE);
    });
    expect(pty.written).toEqual([]);
    page.close();
  });
});
