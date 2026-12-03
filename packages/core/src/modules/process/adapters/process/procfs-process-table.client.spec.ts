import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";

import type { ProcessRow } from "@repo/core/libs/process/process-tree";
import {
  parseStat,
  ProcfsProcessTableClient,
} from "@repo/core/modules/process/adapters/process/procfs-process-table.client";
import { PsProcessTableClient } from "@repo/core/modules/process/adapters/process/ps-process-table.client";
import { describe, expect, it } from "vitest";

const MARKER = "VERDIKT_SPEC_MARKER";
const BOOT_TIME = 1_700_000_000;

async function loaded(): Promise<ProcfsProcessTableClient> {
  const client = new ProcfsProcessTableClient();
  await client.load();
  return client;
}

function startOfSelf(rows: ProcessRow[]): number | null {
  return (
    rows.find((entry) => entry.pid === process.pid)?.startedAtSeconds ?? null
  );
}

describe("parseStat", () => {
  it("reads the parent, the group, the state and the start time from the boot time and the ticks", () => {
    expect(
      parseStat({
        pid: 42,
        stat: "42 (a (strange) name) S 7 42 42 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 12345 0 0\n",
        bootTimeSeconds: BOOT_TIME,
      }),
    ).toEqual({
      pid: 42,
      ppid: 7,
      pgid: 42,
      startedAtSeconds: BOOT_TIME + 123,
      isZombie: false,
    });
  });

  it("tells a zombie", () => {
    expect(
      parseStat({
        pid: 43,
        stat: "43 (gone) Z 42 42 42 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 99 0 0\n",
        bootTimeSeconds: BOOT_TIME,
      })?.isZombie,
    ).toBe(true);
  });

  it("reads nothing from a line cut short", () => {
    expect(
      parseStat({
        pid: 44,
        stat: "44 (cut) S 1 44",
        bootTimeSeconds: BOOT_TIME,
      }),
    ).toBeNull();
  });
});

describe("ProcfsProcessTableClient", () => {
  it("refuses to read before it is loaded", async () => {
    await expect(new ProcfsProcessTableClient().read()).rejects.toThrow(
      "not loaded",
    );
  });
});

describe.runIf(process.platform === "linux")(
  "ProcfsProcessTableClient on this machine",
  () => {
    it("reads the same pid, parent and group as the system", async () => {
      const client = await loaded();
      const child = spawn(
        process.execPath,
        ["-e", "setTimeout(() => {}, 5000)"],
        { detached: true, stdio: "ignore" },
      );
      try {
        const row = (await client.read()).find(
          (entry) => entry.pid === child.pid,
        );

        expect(row?.ppid).toBe(process.pid);
        expect(row?.pgid).toBe(child.pid);
        expect(row?.isZombie).toBe(false);
      } finally {
        child.kill("SIGKILL");
      }
    });

    it("gives the same start time as ps, because isSameProcess compares them strictly", async () => {
      const client = await loaded();
      const fromProcfs = startOfSelf(await client.read());
      const fromPs = startOfSelf(await new PsProcessTableClient().read());

      expect(fromProcfs).not.toBeNull();
      expect(fromProcfs).toBe(fromPs);
    });

    it("reads the exact marker, the command and the cwd of a node child", async () => {
      const client = await loaded();
      const cwd = realpathSync(tmpdir());
      const child = spawn(
        process.execPath,
        ["-e", "setTimeout(() => {}, 5000)", "", `${MARKER}=in-argv`],
        {
          argv0: "node",
          cwd,
          stdio: "ignore",
          env: { [MARKER]: "from-env", [`${MARKER}_LONGER`]: "other" },
        },
      );
      try {
        if (child.pid === undefined) throw new Error("the child never started");
        await new Promise((resolve) => {
          setTimeout(resolve, 200);
        });

        const details = client.inspect(child.pid, MARKER);

        expect(details.marker).toBe("from-env");
        expect(details.command).toContain("in-argv");
        expect(details.cwd).toBe(cwd);
      } finally {
        child.kill("SIGKILL");
      }
    });

    it("finds no marker on a process that does not carry it", async () => {
      const client = await loaded();

      expect(client.inspect(process.pid, "VERDIKT_NOT_SET").marker).toBeNull();
    });

    it("returns nothing for a pid that does not exist", async () => {
      const client = await loaded();

      expect(client.inspect(999_999_999, MARKER)).toEqual({
        command: null,
        marker: null,
        cwd: null,
      });
    });
  },
);
