import { Inject, Injectable } from "@nestjs/common";
import {
  SCRIPT_MAX_BYTES,
  scriptTextOf,
  strictUtf8,
} from "@repo/core/libs/fs/script-file";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  type BroughtScript,
  isToolFile,
} from "@repo/core/modules/flow/domain/flow/brought-script.types";
import { FlowInputsRefusedException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { FlowSnapshot } from "@repo/core/modules/flow/domain/flow/flow.types";
import { AskedScriptsDomainService } from "@repo/core/modules/flow/domain/services/asked-scripts/asked-scripts.domain-service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  type BroughtFile,
  type RepoPlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export interface TaskScripts {
  worktree: string;
  ownsWorktree: boolean;
  isUntouched: (script: BroughtScript) => Promise<boolean>;
}

function isOneOf(
  scripts: readonly BroughtScript[],
  { path, fingerprint }: BroughtScript,
): boolean {
  return scripts.some(
    (script) => script.path === path && script.fingerprint === fingerprint,
  );
}

@Injectable()
export class TaskScriptsService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly trust: TrustService,
    private readonly asked: AskedScriptsDomainService,
  ) {}

  public async of(taskId: string): Promise<TaskScripts | null> {
    const [place, ownsWorktree] = await Promise.all([
      this.worktrees.repoPlaceOf(taskId),
      this.worktrees.ownsFolder(taskId),
    ]);
    if (place === null) {
      return null;
    }
    let read: Promise<(script: BroughtScript) => Promise<boolean>> | null =
      null;
    return {
      worktree: place.path,
      ownsWorktree,
      isUntouched: async (script) => {
        read ??= this.untouchedIn(taskId, place);
        return ownsWorktree && (await read)(script);
      },
    };
  }

  public filesIn(snapshot: FlowSnapshot): BroughtFile[] {
    return [
      ...this.asked
        .scriptsOf(snapshot.steps)
        .filter(
          (script) =>
            script.level === "project" && isOneOf(snapshot.brought, script),
        ),
      ...snapshot.brought.filter(isToolFile),
    ].map(({ path, content }) => ({ path, content }));
  }

  public async filesOf(taskId: string): Promise<BroughtFile[]> {
    const runs = await this.runs.ofTasks([taskId]);
    return [
      ...new Map(
        runs
          .flatMap((run) => this.filesIn(run.snapshot))
          .map((file) => [file.path, file]),
      ).values(),
    ];
  }

  public async bring(taskId: string, snapshot: FlowSnapshot): Promise<void> {
    const files = this.filesIn(snapshot);
    const task = files.length === 0 ? null : await this.of(taskId);
    if (task !== null) {
      await Promise.all(files.map((file) => this.checkReplaceable(file, task)));
    }
    await this.worktrees.bring(taskId, files);
  }

  private async checkReplaceable(
    { path, content }: BroughtFile,
    task: TaskScripts,
  ): Promise<void> {
    const there = scriptTextOf(
      await this.disk.readScript({ place: task.worktree, path }),
    );
    if (
      there.kind === "missing" ||
      (there.kind === "file" && there.content === content) ||
      (there.kind === "file" &&
        (await task.isUntouched({
          path,
          fingerprint: this.trust.fingerprintOf(there.content),
        })))
    ) {
      return;
    }
    throw new FlowInputsRefusedException(
      `./${path} changed in this task meanwhile: start the flow again to run it as the task has it.`,
      { metadata: { path } },
    );
  }

  private async untouchedIn(
    taskId: string,
    place: RepoPlace,
  ): Promise<(script: BroughtScript) => Promise<boolean>> {
    const [{ root }, runs] = await Promise.all([
      this.repos.get(place.repoId),
      this.runs.ofTasks([taskId]),
    ]);
    const startRef = await this.repos.startRefOf(
      { root },
      {
        startRef: null,
        taskId,
      },
    );
    const start = await this.repos.startOf({
      root,
      worktree: place.path,
      startRef,
    });
    const brought = runs.flatMap((run) => run.snapshot.brought);
    const inUse = runs
      .filter((run) => !run.isOver())
      .flatMap((run): BroughtScript[] => [
        ...this.asked.scriptsOf(run.snapshot.steps),
        ...run.snapshot.brought.filter(isToolFile),
      ]);
    return async (script) =>
      !isOneOf(inUse, script) &&
      (isOneOf(brought, script) ||
        (start !== null &&
          (await this.fingerprintAt({ root, commit: start }, script.path)) ===
            script.fingerprint));
  }

  private async fingerprintAt(
    at: { root: string; commit: string },
    path: string,
  ): Promise<string | null> {
    const blob = await this.repos.baseFile({
      ...at,
      path,
      maxBytes: SCRIPT_MAX_BYTES,
    });
    const content =
      blob?.mode === "file" && blob.bytes !== null
        ? strictUtf8(blob.bytes)
        : null;
    return content === null ? null : this.trust.fingerprintOf(content);
  }
}
