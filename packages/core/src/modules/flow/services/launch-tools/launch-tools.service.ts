import { Injectable } from "@nestjs/common";
import type { BroughtToolFile } from "@repo/core/modules/flow/domain/flow/brought-script.types";
import type { SnapshotStep } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LaunchTools } from "@repo/core/modules/flow/domain/flow/launch-tools.types";
import type { UnreadScript } from "@repo/core/modules/flow/domain/flow/unread-script.types";
import {
  isNamedBy,
  type ToolsOfSteps,
  ToolStepDomainService,
} from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import {
  type TaskScripts,
  TaskScriptsService,
} from "@repo/core/modules/flow/services/task-scripts/task-scripts.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  type OfferedTool,
  ToolService,
} from "@repo/core/modules/tool/tool.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

interface LaunchToolsPlace {
  repoId: string;
  startRef: string | null;
  taskId: string | null;
}

export interface LaunchToolsInput extends LaunchToolsPlace {
  steps: readonly SnapshotStep[];
  onCheckout: boolean;
  tools: readonly OfferedTool[];
}

export interface FrozenTools {
  tools: LaunchTools | null;
  brought: BroughtToolFile[];
  unread: UnreadScript[];
}

export interface ToolsLeaving {
  tools: LaunchTools | null;
  withoutTools: readonly string[];
}

interface PlacedTools {
  tools: OfferedTool[];
  brought: BroughtToolFile[];
  unread: UnreadScript[];
}

const NONE: FrozenTools = { tools: null, brought: [], unread: [] };

@Injectable()
export class LaunchToolsService {
  public constructor(
    private readonly repos: RepoService,
    private readonly tools: ToolService,
    private readonly toolSteps: ToolStepDomainService,
    private readonly taskScripts: TaskScriptsService,
    private readonly trust: TrustService,
  ) {}

  public async of({
    repoId,
    startRef,
    taskId,
    steps,
    onCheckout,
    tools,
  }: LaunchToolsInput): Promise<FrozenTools> {
    const used = this.toolSteps.usedBy(steps, tools);
    if (used.needed.length === 0 && used.named.length === 0) {
      return NONE;
    }
    const repo = await this.repos.get(repoId);
    const task = taskId === null ? null : await this.taskScripts.of(taskId);
    const placed = await this.placed(used, {
      root: repo.root,
      task,
      onCheckout,
    });
    return {
      tools: {
        root: repo.root,
        branch:
          task !== null || onCheckout
            ? await this.repos.currentBranch({
                root: task?.worktree ?? repo.root,
              })
            : await this.repos.startNameOf({ root: repo.root, ref: startRef }),
        tools: placed.tools,
        needed: used.needed,
        unreadable: [],
      },
      brought: placed.brought,
      unread: placed.unread,
    };
  }

  public async byHand({
    repoId,
    startRef,
    taskId,
  }: LaunchToolsPlace): Promise<LaunchTools | null> {
    if (taskId !== null) {
      return null;
    }
    const { root } = await this.repos.get(repoId);
    const start = await this.repos.startAt({ root, ref: startRef });
    const commit = start?.commit ?? (await this.repos.headOf(root));
    const tools =
      commit === null ? [] : await this.tools.projectAt({ root, commit });
    return tools.length === 0
      ? null
      : {
          root,
          branch: await this.repos.startNameOf({ root, ref: startRef }),
          tools,
          needed: [],
          unreadable: [],
        };
  }

  public leaveOut(
    taskId: string,
    { tools, withoutTools }: ToolsLeaving,
  ): Promise<void> {
    const needed = tools?.needed ?? [];
    const names = withoutTools.filter((name) => !needed.includes(name));
    return this.tools.leaveOut({
      taskId,
      names,
      broughtBack: (tools?.tools ?? [])
        .map(({ name }) => name)
        .filter((name) => !names.includes(name)),
    });
  }

  private async placed(
    used: ToolsOfSteps,
    {
      root,
      task,
      onCheckout,
    }: { root: string; task: TaskScripts | null; onCheckout: boolean },
  ): Promise<PlacedTools> {
    if (task === null) {
      return onCheckout ? this.inFolder(used, root) : this.inNewTask(used);
    }
    return task.ownsWorktree
      ? this.inTask(used, task)
      : this.inFolder(used, task.worktree);
  }

  private inNewTask({ tools }: ToolsOfSteps): PlacedTools {
    return {
      tools,
      brought: tools
        .filter(({ at }) => at.commit === null)
        .flatMap((tool) => this.filesOf(tool)),
      unread: [],
    };
  }

  private async inFolder(
    { tools, needed, named }: ToolsOfSteps,
    root: string,
  ): Promise<PlacedTools> {
    const there = this.tools.merged(
      await Promise.all([
        this.tools.personal(),
        this.tools.projectAt({ root, commit: null }),
      ]),
    );
    const isThere = (name: string): boolean =>
      there.some((tool) => tool.name === name);
    return {
      tools: there.filter(
        (tool) =>
          needed.includes(tool.name) ||
          named.some((name) => isNamedBy(tool, name)),
      ),
      brought: [],
      unread: tools
        .filter(({ name }) => needed.includes(name) && !isThere(name))
        .flatMap(({ files: [path = ""] }) => [{ path, missing: true }]),
    };
  }

  private async inTask(
    { tools }: ToolsOfSteps,
    task: TaskScripts,
  ): Promise<PlacedTools> {
    const there = new Map(
      (await this.tools.projectAt({ root: task.worktree, commit: null })).map(
        (tool) => [tool.name, tool],
      ),
    );
    const placed = await Promise.all(
      tools.map(async (tool): Promise<PlacedTools> => {
        const held = there.get(tool.name) ?? null;
        if (tool.level === "personal" && held === null) {
          return { tools: [tool], brought: [], unread: [] };
        }
        if (held !== null && !(await this.isReplaced(held, { tool, task }))) {
          return { tools: [held], brought: [], unread: [] };
        }
        return { tools: [tool], brought: this.filesOf(tool), unread: [] };
      }),
    );
    return {
      tools: placed.flatMap((one) => one.tools),
      brought: placed.flatMap((one) => one.brought),
      unread: [],
    };
  }

  private async isReplaced(
    held: OfferedTool,
    { tool, task }: { tool: OfferedTool; task: TaskScripts },
  ): Promise<boolean> {
    if (tool.level === "personal" || held.fingerprint === tool.fingerprint) {
      return false;
    }
    const untouched = await Promise.all(
      this.filesOf(held).map((file) => task.isUntouched(file)),
    );
    return untouched.every(Boolean);
  }

  private filesOf({ level, files, read }: OfferedTool): BroughtToolFile[] {
    if (level === "personal") {
      return [];
    }
    const [script = ""] = files;
    const folder = script.slice(0, script.length - read.path.length);
    return [
      { path: script, content: read.content },
      ...read.helpers.flatMap(({ path, read: helper }) =>
        helper.kind === "text"
          ? [{ path: `${folder}${path}`, content: helper.content }]
          : [],
      ),
    ].map((file) => ({
      ...file,
      fingerprint: this.trust.fingerprintOf(file.content),
    }));
  }
}
