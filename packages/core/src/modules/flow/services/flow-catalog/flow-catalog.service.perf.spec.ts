import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import { realFlowDisks } from "@repo/core/test-utils/flow-testing";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  bootTaskCreation,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { recordPerfFigure } from "../../../../../../../scripts/test-env/perf-figures.mts";

const REPOS = 6;
const FLOWS = 30;
const SKILLS = 40;
const OPENED = 9;
const PATH = process.env.PATH ?? "";

let top: string;
let processes: RealProcessBed;
let bed: TaskCreationBed;

beforeEach(async () => {
  top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-flow-perf-")));
  vi.stubEnv("HOME", join(top, "home"));
  processes = await bootRealProcessService();
  bed = await bootTaskCreation({
    overrides: [
      ...realGitAndDisk({
        processes: processes.service,
        path: PATH,
        keptDocuments: join(top, "archived-documents"),
      }),
      ...realFlowDisks(),
    ],
  });
});

afterEach(async () => {
  await bed.module.close();
  await processes.close();
  vi.unstubAllEnvs();
  await rm(top, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): void {
  execFileSync(
    "git",
    ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args],
    { cwd, stdio: "ignore" },
  );
}

async function put(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
}

async function addRepo(index: number): Promise<string> {
  const root = join(top, `repo-${String(index)}`);
  await mkdir(root);
  git(root, "init", "--quiet", "--initial-branch=main");
  for (let at = 0; at < SKILLS; at += 1) {
    await put(
      join(root, `.claude/skills/skill-${String(at)}/SKILL.md`),
      `---\ndescription: Skill ${String(at)}\n---\n${"Do the work.\n".repeat(50)}`,
    );
  }
  for (let at = 0; at < FLOWS; at += 1) {
    await put(
      join(root, `.verdikt/flows/flow-${String(at)}.yaml`),
      `steps:\n  - skill: skill-${String(at)}\n  - script: .verdikt/scripts/check-${String(at)}.sh\n  - skill: skill-0\n`,
    );
    await put(
      join(root, `.verdikt/scripts/check-${String(at)}.sh`),
      "echo done\n",
    );
  }
  git(root, "add", ".");
  git(root, "commit", "--quiet", "-m", "first");
  git(top, "clone", "--quiet", "--bare", root, `${root}.git`);
  git(root, "remote", "add", "origin", `${root}.git`);
  git(root, "fetch", "--quiet", "origin");
  await put(join(root, ".verdikt/scripts/check-1.sh"), "echo changed\n");
  await bed.addRepo({ root });
  return root;
}

async function timed(work: () => Promise<unknown>): Promise<number> {
  const start = performance.now();
  await work();
  return performance.now() - start;
}

function median(values: readonly number[]): number {
  return (
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ??
    Number.NaN
  );
}

it(`opens a flow among ${String(REPOS)} repos of ${String(FLOWS)} flows and ${String(SKILLS)} skills, its time recorded`, async () => {
  for (let index = 0; index < REPOS; index += 1) {
    await addRepo(index);
  }
  const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());
  const flows = groups.flatMap((group) => group.flows);
  expect(flows).toHaveLength(REPOS * FLOWS);
  const opened = flows.slice(0, OPENED);

  const spent: number[] = [];
  for (const { id } of opened) {
    spent.push(
      await timed(async () => {
        const detail = await bed.queries.execute(
          new GetFlowQuery({ startRef: null, taskId: null, id, from: "base" }),
        );
        expect(detail?.steps).toHaveLength(3);
      }),
    );
  }
  const listed = await timed(() =>
    bed.queries.execute(new ListFlowGroupsQuery()),
  );

  recordPerfFigure({
    name: `host opens a flow, ${String(REPOS)} repos (median of ${String(OPENED)})`,
    value: median(spent),
  });
  recordPerfFigure({
    name: `host lists the flows of ${String(REPOS)} repos (one run)`,
    value: listed,
  });
  expect(median(spent)).toBeGreaterThan(0);
  expect(listed).toBeGreaterThan(0);
});
