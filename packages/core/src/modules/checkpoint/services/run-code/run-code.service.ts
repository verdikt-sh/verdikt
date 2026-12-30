import { Injectable } from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { LruMap } from "@repo/core/libs/cache/lru-map";
import type {
  KeptCode,
  RunCode,
  RunCodeAt,
  RunCodeCounts,
  RunCodeFile,
  RunCodeInput,
  RunDocument,
  RunsOfTask,
} from "@repo/core/modules/checkpoint/domain/checkpoint/run-code.types";
import { CheckpointRefDomainService } from "@repo/core/modules/checkpoint/domain/services/checkpoint-ref/checkpoint-ref.domain-service";
import { BranchChoiceService } from "@repo/core/modules/checkpoint/services/branch-choice/branch-choice.service";
import {
  CheckpointTakingService,
  type CodeWorkspace,
} from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { RunBeforeRestartService } from "@repo/core/modules/checkpoint/services/run-before-restart/run-before-restart.service";
import { RunBranchesService } from "@repo/core/modules/checkpoint/services/run-branches/run-branches.service";
import { RunDocumentService } from "@repo/core/modules/checkpoint/services/run-document/run-document.service";
import { type GitChange, GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  playedRunIn,
  runDocumentsOf,
  runNumberOf,
} from "@repo/sdk/variant-path";

type Counts = Omit<RunCodeCounts, "runKey">;

interface ReadCode extends KeptCode {
  content: string;
}

interface SharedCounts {
  run: CoalescedRun;
  latest: RunCodeCounts[];
}

interface KeptCodes {
  start: string | null;
  last: ReadonlyMap<string, KeptCode>;
}

const RUNS_AT_ONCE = 4;
const DOCUMENTS_AT_ONCE = 4;
const COUNTS_KEPT = 512;
const SHARED_KEPT = 64;
const DOCUMENT_MAX_BYTES = 16 * 1024 * 1024;

const UNLISTED = "git could not list the files of a run";

function total(files: readonly GitChange[], side: "added" | "removed"): number {
  return files.reduce((sum, file) => sum + (file[side] ?? 0), 0);
}

function same(one: Uint8Array, other: Uint8Array): boolean {
  return Buffer.compare(one, other) === 0;
}

@Injectable()
export class RunCodeService {
  private readonly logger: LoggerPort;
  private readonly counted = new LruMap<Counts>(COUNTS_KEPT);
  private readonly shared = new LruMap<SharedCounts>(SHARED_KEPT);

  public constructor(
    private readonly git: GitService,
    private readonly worktrees: WorktreeService,
    private readonly refs: CheckpointRefDomainService,
    private readonly names: RunDocumentService,
    private readonly taking: CheckpointTakingService,
    private readonly branches: RunBranchesService,
    private readonly choice: BranchChoiceService,
    private readonly former: RunBeforeRestartService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "checkpoint" });
  }

  public async list({ taskId, runs }: RunsOfTask): Promise<RunCodeAt[] | null> {
    const workspace = await this.taking.workspaceOf(taskId);
    if (workspace === null) {
      return null;
    }
    const [there, current, recorded, last] = await Promise.all([
      this.choice.runIn(workspace, { taskId, runs }),
      this.git.currentBranch(workspace.root),
      this.branches.ofTasks([taskId]),
      this.lastOf(workspace, taskId),
    ]);
    const known = [...last.keys(), ...recorded.map(({ runKey }) => runKey)];
    return this.former.withFormer(runs, known).map((runKey) => {
      const isThere = runKey === there;
      const own = recorded.find((one) => one.runKey === runKey)?.branch ?? null;
      const kept = last.has(runKey) ? "checkpoint" : null;
      return {
        runKey,
        branch: isThere ? (current ?? own) : own,
        source: isThere ? "worktree" : kept,
      };
    });
  }

  public async counts(input: RunsOfTask): Promise<RunCodeCounts[]> {
    const shared = this.sharedOf(input);
    await shared.run.run();
    return shared.latest;
  }

  public async read({
    taskId,
    runs,
    runKey,
    against,
  }: RunCodeInput): Promise<RunCode | null> {
    const workspace = await this.taking.workspaceOf(taskId);
    if (workspace === null) {
      return null;
    }
    const [there, kept] = await Promise.all([
      this.choice.runIn(workspace, { taskId, runs }),
      this.keptOf(workspace, taskId),
    ]);
    const codeOf = (key: string): Promise<KeptCode | null> =>
      this.codeOf(workspace, {
        place: { taskId, runKey: key },
        there,
        kept,
      });
    const [code, other] = await Promise.all([
      codeOf(runKey),
      against === null ? null : codeOf(against),
    ]);
    const from = against === null ? kept.start : (other?.commit ?? null);
    if (code === null || from === null) {
      return null;
    }
    const { commit: to, head } = code;
    const [changed, loose, written] = await Promise.all([
      this.changes(workspace, { from, to }),
      this.changes(workspace, { from: head, to }),
      this.changes(workspace, { from: kept.start ?? from, to }),
    ]);
    return {
      from,
      to,
      files: this.filesIn(workspace, { changed, loose, written }),
      documents: await this.documentsOf(workspace, {
        code,
        written,
        isThere: runKey === there,
      }),
    };
  }

  private sharedOf(input: RunsOfTask): SharedCounts {
    const key = [input.taskId, ...input.runs].join("\0");
    const known = this.shared.get(key);
    if (known !== null) {
      return known;
    }
    const shared: SharedCounts = {
      run: new CoalescedRun(async () => {
        shared.latest = await this.countedNow(input);
      }),
      latest: [],
    };
    this.shared.set(key, { value: shared, size: 1 });
    return shared;
  }

  private async countedNow({
    taskId,
    runs,
  }: RunsOfTask): Promise<RunCodeCounts[]> {
    const workspace = await this.taking.workspaceOf(taskId);
    if (workspace === null) {
      return [];
    }
    const [there, kept] = await Promise.all([
      this.choice.runIn(workspace, { taskId, runs }),
      this.keptOf(workspace, taskId),
    ]);
    const { start } = kept;
    if (start === null) {
      return [];
    }
    const played = this.former.withFormer(runs, kept.last.keys());
    const counted = await inBatches(played, {
      size: RUNS_AT_ONCE,
      map: async (runKey) => {
        try {
          const code = await this.codeOf(workspace, {
            place: { taskId, runKey },
            there,
            kept,
          });
          return code === null
            ? null
            : { runKey, ...(await this.countsOf(workspace, { code, start })) };
        } catch (error) {
          this.logger.warn("the files of a run were not counted", {
            taskId,
            runKey,
            err: error,
          });
          return null;
        }
      },
    });
    return counted.filter((one) => one !== null);
  }

  private filesIn(
    { taskFolder }: CodeWorkspace,
    {
      changed,
      loose,
      written,
    }: Readonly<Record<"changed" | "loose" | "written", readonly GitChange[]>>,
  ): RunCodeFile[] {
    const uncommitted = new Set(loose.map(({ path }) => path));
    const own = new Set(written.map(({ path }) => path));
    return this.names
      .codeIn(changed, taskFolder)
      .toSorted((one, next) => one.path.localeCompare(next.path))
      .map((file) => ({
        ...file,
        committed:
          file.change === "deleted" &&
          !own.has(file.path) &&
          !uncommitted.has(file.path)
            ? null
            : !uncommitted.has(file.path),
      }));
  }

  private async countsOf(
    workspace: CodeWorkspace,
    { code, start }: { code: ReadCode; start: string },
  ): Promise<Counts> {
    const { runKey, commit, head, content } = code;
    const { root, taskFolder } = workspace;
    const key = [root, taskFolder ?? "", start, head, content, runKey].join(
      "\0",
    );
    const known = this.counted.get(key);
    if (known !== null) {
      return known;
    }
    const [changed, loose] = await Promise.all([
      this.changes(workspace, { from: start, to: commit }),
      this.changes(workspace, { from: head, to: commit }),
    ]);
    const files = this.filesIn(workspace, {
      changed,
      loose,
      written: changed,
    });
    const counts = {
      files: files.length,
      added: total(files, "added"),
      removed: total(files, "removed"),
      uncommitted: files.filter(({ committed }) => committed === false).length,
      documents: this.names.documentsIn(changed, { taskFolder, runKey }).length,
    };
    this.counted.set(key, { value: counts, size: 1 });
    return counts;
  }

  private async codeOf(
    workspace: CodeWorkspace,
    {
      place,
      there,
      kept,
    }: {
      place: { taskId: string; runKey: string };
      there: string | null;
      kept: KeptCodes;
    },
  ): Promise<ReadCode | null> {
    if (place.runKey !== there) {
      const last = kept.last.get(place.runKey) ?? null;
      return last && { ...last, content: last.commit };
    }
    const now = await this.taking.now(workspace);
    return now === null
      ? null
      : { ...place, commit: now.commit, head: now.head, content: now.tree };
  }

  private async lastOf(
    { root }: CodeWorkspace,
    taskId: string,
  ): Promise<ReadonlyMap<string, KeptCode>> {
    return (await this.checkpointsOf(root, taskId)).last;
  }

  private async keptOf(
    { root }: CodeWorkspace,
    taskId: string,
  ): Promise<KeptCodes> {
    const [{ first, last }, { startRef }, head] = await Promise.all([
      this.checkpointsOf(root, taskId),
      this.worktrees.startOf(taskId),
      this.git.head(root),
    ]);
    const from = first ?? head;
    const left =
      from === null
        ? null
        : ((await this.leftAt(root, { base: startRef, from })) ??
          (await this.leftAt(root, {
            base: await this.git.defaultBase(root),
            from,
          })));
    return { start: left ?? from, last };
  }

  private leftAt(
    root: string,
    { base, from }: { base: string | null; from: string },
  ): Promise<string | null> {
    return base === null
      ? Promise.resolve(null)
      : this.git.mergeBase({ root, from: base, to: from });
  }

  private async checkpointsOf(
    root: string,
    taskId: string,
  ): Promise<{ first: string | null; last: ReadonlyMap<string, KeptCode> }> {
    const listed = await this.git.refsUnder({
      root,
      prefix: this.refs.ofTask(taskId),
    });
    const last = new Map<string, KeptCode>();
    const steps: { run: number; seq: number; head: string }[] = [];
    for (const { ref, commit, parent } of listed) {
      const at = this.refs.placeOf(taskId, ref);
      if (at === null || parent === null) {
        continue;
      }
      const { runKey, seq } = at;
      if (playedRunIn(runKey) === null) {
        continue;
      }
      if (seq === null) {
        last.set(runKey, { taskId, runKey, commit, head: parent });
      } else {
        steps.push({ run: runNumberOf(runKey), seq, head: parent });
      }
    }
    const [first = null] = steps.toSorted(
      (one, other) => one.run - other.run || one.seq - other.seq,
    );
    return { first: first?.head ?? null, last };
  }

  private async changes(
    { root }: CodeWorkspace,
    { from, to }: { from: string; to: string },
  ): Promise<GitChange[]> {
    const changes = await this.git.changesBetween({ root, from, to });
    if (changes === null) {
      throw new Error(UNLISTED);
    }
    return changes;
  }

  private documentsOf(
    workspace: CodeWorkspace,
    {
      code,
      written,
      isThere,
    }: { code: KeptCode; written: readonly GitChange[]; isThere: boolean },
  ): Promise<RunDocument[]> {
    const { taskFolder } = workspace;
    const { runKey } = code;
    return inBatches(this.names.documentsIn(written, { taskFolder, runKey }), {
      size: DOCUMENTS_AT_ONCE,
      map: async ({ name, path }) => ({
        name,
        path,
        onDisk: isThere ? path : await this.onDisk(workspace, { code, name }),
      }),
    });
  }

  private async onDisk(
    { root, taskFolder }: CodeWorkspace,
    { code, name }: { code: KeptCode; name: string },
  ): Promise<string | null> {
    const { taskId, runKey, commit } = code;
    const blob = await this.git.treeFile({
      root,
      commit,
      path: `${taskFolder}/${name}`,
      maxBytes: DOCUMENT_MAX_BYTES,
    });
    const bytes = blob?.bytes ?? null;
    if (bytes === null) {
      return null;
    }
    for (const place of [`${runDocumentsOf(runKey)}/${name}`, name]) {
      const path = `${taskFolder}/${place}`;
      const file = await this.worktrees.readFile(taskId, {
        path,
        maxBytes: DOCUMENT_MAX_BYTES,
        sniffBytes: 0,
      });
      if (file?.complete === true && same(file.bytes, bytes)) {
        return path;
      }
    }
    return null;
  }
}
