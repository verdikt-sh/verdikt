import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { AddFlowExampleCommand } from "@repo/core/modules/flow/commands/add-flow-example/add-flow-example.command";
import { IMPROVE_TOOLS_EXAMPLE } from "@repo/core/modules/flow/domain/flow-example/improve-tools.catalog";
import {
  FlowFileNotCreatedException,
  FlowNameTakenException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import { ListFlowExamplesQuery } from "@repo/core/modules/flow/queries/list-flow-examples/list-flow-examples.query";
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NAME = "improve-tools";
const OPEN_PR = ".claude/skills/open-pr/SKILL.md";
const CHECK = "scripts/check-tools.sh";
const EXECUTABLE = 0o100;
const SETUP_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function git(cwd: string, ...args: string[]): void {
  const ran = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (ran.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(ran.stderr)}`);
  }
}

describe("FlowExampleService", () => {
  let top: string;
  let root: string;
  let repoId: string;
  let processes: RealProcessBed;
  let bed: TaskCreationBed;

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-example-")));
    root = join(top, "platform");
    vi.stubEnv("HOME", join(top, "home"));
    await mkdir(root);
    await mkdir(join(top, "home"));
    await writeFile(join(root, "README.md"), "Platform\n");
    git(root, "init", "--quiet", "--initial-branch=main");
    git(root, "add", "--all");
    git(root, "commit", "--quiet", "-m", "start");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      overrides: [
        ...realGitAndDisk({
          processes: processes.service,
          path: SETUP_ENV.PATH,
          keptDocuments: join(top, "archived-documents"),
        }),
        ...realFlowDisks(),
      ],
    });
    ({ id: repoId } = await bed.addRepo({ root }));
  });

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    vi.unstubAllEnvs();
    await rm(top, { recursive: true, force: true });
  });

  async function put(path: string, text: string): Promise<void> {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }

  const read = (path: string) => readFile(join(root, path), "utf8");
  const add = (name = NAME) =>
    bed.commands.execute(new AddFlowExampleCommand({ repoId, name }));
  const listed = async () =>
    (await bed.queries.execute(new ListFlowExamplesQuery({ repoId }))).examples;

  it("writes a flow Verdikt can start, with its skills and its scripts", async () => {
    const { id } = await add();

    for (const { path, text } of IMPROVE_TOOLS_EXAMPLE.files) {
      await expect(read(path)).resolves.toBe(text);
    }
    const { mode } = await stat(join(root, CHECK));
    expect(mode & EXECUTABLE).toBe(EXECUTABLE);
    const flow = await bed.queries.execute(
      new GetFlowQuery({ id, from: "local", startRef: null, taskId: null }),
    );
    expect(flow).toMatchObject({
      name: NAME,
      problem: null,
      defaults: { trustTools: true },
      description: IMPROVE_TOOLS_EXAMPLE.description,
    });
  });

  it("keeps a file that is already there, and says so before", async () => {
    await put(OPEN_PR, "ours\n");

    await expect(listed()).resolves.toEqual([
      {
        name: NAME,
        description: IMPROVE_TOOLS_EXAMPLE.description,
        taken: false,
        files: IMPROVE_TOOLS_EXAMPLE.files.map(({ path }) => ({
          path,
          exists: path === OPEN_PR,
        })),
      },
    ]);
    await add();

    await expect(read(OPEN_PR)).resolves.toBe("ours\n");
  });

  it("refuses when the repository has a flow of this name, and writes nothing", async () => {
    await put(`.verdikt/flows/${NAME}.yml`, "steps:\n  - run: ./a.sh\n");

    await expect(listed()).resolves.toMatchObject([{ taken: true }]);
    await expect(add()).rejects.toThrow(FlowNameTakenException);

    await expect(read(CHECK)).rejects.toThrow("ENOENT");
  });

  it("writes no flow when one of its files could not be written", async () => {
    await put("scripts", "a file, not a folder\n");

    await expect(add()).rejects.toThrow(FlowFileNotCreatedException);

    await expect(read(`.verdikt/flows/${NAME}.yaml`)).rejects.toThrow("ENOENT");
  });

  it("refuses an example it does not have", async () => {
    await expect(add("other")).rejects.toThrow(FlowNotFoundException);
  });
});
