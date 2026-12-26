import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { EventBus, ofType } from "@nestjs/cqrs";
import { AnswerStepCommand } from "@repo/core/modules/flow/commands/answer-step/answer-step.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  GIT_ENV,
  type GitCommand,
} from "@repo/core/test-utils/checkpoint-testing";
import {
  createFlowTask,
  realFlowDisks,
} from "@repo/core/test-utils/flow-testing";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import {
  bootTaskCreation,
  firstSessionOf,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { realVariantDisk } from "@repo/core/test-utils/variant-testing";
import { vi } from "vitest";

export const GIT_WAIT = { timeout: 10_000 };

type StartedStep = FlowScriptStepStartedEvent["props"];

export interface EndedStepOptions {
  files?: Record<string, string>;
  status?: "success" | "failed";
}

export interface FlowCodeBed {
  bed: TaskCreationBed;
  flows: FlowService;
  repo: string;
  started: FlowScriptStepStartedEvent[];
  root: () => string;
  put: (files: Record<string, string>) => Promise<void>;
  textOf: (path: string) => Promise<string | null>;
  runsNow: () => Promise<FlowRunAggregate[]>;
  runOf: (key: string) => Promise<FlowRunAggregate>;
  over: (key: string) => Promise<FlowRunAggregate>;
  launched: (prompt: string) => Promise<void>;
  step: (count: number, ended?: EndedStepOptions) => Promise<StartedStep>;
  chosen: (run: FlowRunAggregate, answer: string) => Promise<void>;
  close: () => Promise<void>;
}

export async function putFiles(
  folder: string,
  files: Record<string, string>,
): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), text);
    if (path.endsWith(".sh")) {
      await chmod(join(folder, path), 0o755);
    }
  }
}

export async function bootFlowCode({
  taskId,
  files,
  git,
}: {
  taskId: string;
  files: Record<string, string>;
  git: GitCommand;
}): Promise<FlowCodeBed> {
  const top = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-run-code-")),
  );
  const repo = join(top, "platform");
  git(top, "init", "--quiet", "--initial-branch=main", repo);
  await putFiles(repo, files);
  git(repo, "add", "--all");
  git(repo, "commit", "--quiet", "-m", "first");
  const processes = await bootRealProcessService();
  const bed = await bootTaskCreation({
    imports: [CoreVariantModule],
    overrides: [
      ...realGitAndDisk({
        processes: processes.service,
        path: GIT_ENV.PATH,
        keptDocuments: join(top, "archived-documents"),
        env: GIT_ENV,
      }),
      ...realFlowDisks(),
      realVariantDisk(processes.service),
    ],
  });
  const repoId = await bed.seedRepo(repo);
  const flows = bed.module.get(FlowService);
  const started: FlowScriptStepStartedEvent[] = [];
  bed.module
    .get(EventBus)
    .pipe(ofType(FlowScriptStepStartedEvent))
    .subscribe((event) => started.push(event));
  const trust = bed.module.get(TrustService);
  for (const [script, content] of Object.entries(files)) {
    if (script.endsWith(".sh")) {
      const fingerprint = trust.fingerprintOf(content);
      await trust.approve({ root: repo, script, content, fingerprint });
    }
  }
  let root = "";
  const runsNow = (): Promise<FlowRunAggregate[]> =>
    bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .ofTasks([taskId]);
  const runOf = (key: string): Promise<FlowRunAggregate> =>
    vi.waitUntil(
      async () => (await runsNow()).find((run) => run.key === key),
      GIT_WAIT,
    );
  return {
    bed,
    flows,
    repo,
    started,
    runsNow,
    runOf,
    root: () => root,
    put: (changed) => putFiles(root, changed),
    textOf: (path) => readFile(join(root, path), "utf8").catch(() => null),
    over: (key) =>
      vi.waitUntil(async () => {
        const run = await runOf(key);
        return run.isOver() ? run : null;
      }, GIT_WAIT),
    launched: async (prompt) => {
      await createFlowTask(
        { commands: bed.commands, repoId },
        {
          startRef: null,
          inputs: null,
          from: "base",
          orgId: null,
          id: taskId,
          prompt,
          session: firstSessionOf(taskId),
        },
      );
      const place = await vi.waitUntil(
        () => bed.module.get(WorktreeService).placeOf(taskId),
        GIT_WAIT,
      );
      root = place.path;
    },
    step: async (count, { files: written = {}, status = "success" } = {}) => {
      const { props } = await vi.waitUntil(() => started[count - 1], GIT_WAIT);
      await flows.codeKept(props);
      await putFiles(root, written);
      const { runId, seq } = props;
      await flows.scriptStepEnded({ runId, seq, status, outputs: {} });
      return props;
    },
    chosen: async ({ id }, answer) => {
      const seq = await vi.waitUntil(async () => {
        const now = (await runsNow()).find((run) => run.id === id);
        return now?.steps.findLast(
          (one) => one.stepId === "pick" && one.isIn("suspended"),
        )?.seq;
      }, GIT_WAIT);
      await bed.commands.execute(
        new AnswerStepCommand({ runId: id, seq, answer, fields: {} }),
      );
    },
    close: async () => {
      await bed.module.close();
      await processes.close();
      await rm(top, { recursive: true, force: true });
    },
  };
}
