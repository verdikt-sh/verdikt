import { bootLoad, LOAD_APP_ROOT } from "@repo/core/test-utils/load-testing";
import { expect, it } from "vitest";

import { recordPerfFigure } from "../../../../../../../scripts/test-env/perf-figures.mts";

const ROWS = 500;
const TASKS = 20;
const SAMPLE_MS = 10_000;
const START = 1000;
const US_PER_MS = 1000;

it(`samples ${String(ROWS)} processes and ${String(TASKS)} containers, the CPU time of one tick recorded`, async () => {
  const bed = await bootLoad();
  const pids = Array.from({ length: ROWS }, (_, at) => LOAD_APP_ROOT + at);
  bed.context.current = {
    tasks: Array.from({ length: TASKS }, (_, at) => ({
      taskId: `task-${String(at)}`,
      repoId: `repo-${String(at % 3)}`,
      worktreePath: `/work/task-${String(at)}`,
      branch: null,
      ports: null,
    })),
    sessionTask: new Map(
      Array.from({ length: TASKS }, (_, at) => [
        `session-${String(at)}`,
        `task-${String(at)}`,
      ]),
    ),
    lanes: [],
    appRootPid: LOAD_APP_ROOT,
  };
  bed.snapshots.current = {
    rows: pids.map((pid, at) => ({
      pid,
      ppid: at === 0 ? 1 : LOAD_APP_ROOT + Math.floor(at / 4),
      pgid: pid,
      startedAtSeconds: START,
      isZombie: false,
    })),
    owned: Array.from({ length: TASKS }, (_, at) => ({
      owner: { kind: "session" as const, id: `session-${String(at)}` },
      members: [{ pid: LOAD_APP_ROOT + 200 + at, startedAtSeconds: START }],
    })),
  };
  for (const pid of pids) {
    bed.usage.set({ pid, cpuNs: 1, memoryBytes: 1024 });
    bed.usage.setCwd(pid, `/work/task-${String(pid % TASKS)}/src`);
  }
  for (let at = 0; at < TASKS; at += 1) {
    bed.containers.run(
      {
        id: `container-${String(at)}`,
        composeWorkingDir: `/work/task-${String(at)}`,
        composeConfigFiles: [`/work/task-${String(at)}/compose.yaml`],
        bindSources: [`/work/task-${String(at)}/data`],
        publicPorts: [4300 + at],
      },
      { cpuNs: 1, memoryBytes: 1024 },
    );
  }
  await bed.sampler.tick();
  for (const pid of pids) {
    bed.usage.set({ pid, cpuNs: 1_000_000, memoryBytes: 2048 });
  }
  bed.clock.advance(SAMPLE_MS);

  const before = process.cpuUsage();
  await bed.sampler.tick();
  const spent = process.cpuUsage(before);
  const cpuMs = (spent.user + spent.system) / US_PER_MS;
  await bed.module.close();

  recordPerfFigure({
    name: `Load: CPU time of one sampler tick over ${String(ROWS)} processes`,
    value: cpuMs,
  });
  expect(cpuMs).toBeGreaterThan(0);
  expect(cpuMs).toBeLessThan(Number.POSITIVE_INFINITY);
});
