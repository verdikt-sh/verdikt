import { join } from "node:path";

import { Injectable } from "@nestjs/common";
import { shownPath } from "@repo/core/libs/paths/shown-path";
import { hasShebang } from "@repo/core/libs/text/shebang";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import type { ToolAskInput } from "@repo/core/modules/tool/adapters/tool-ask/tool-ask.port";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import { ToolHeaderDomainService } from "@repo/core/modules/tool/domain/services/tool-header/tool-header.domain-service";
import { ToolNameDomainService } from "@repo/core/modules/tool/domain/services/tool-name/tool-name.domain-service";
import type {
  HeldVersion,
  ToolAsker,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ReadTool } from "@repo/core/modules/tool/domain/tool/tool.types";
import type {
  ToolAskResponseDto,
  ToolQuestionResponseDto,
} from "@repo/core/modules/tool/mappers/tool-question.response.dto";
import {
  type PlacedTool,
  ToolCatalogService,
  type ToolPlaceRef,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { TOOLS_FOLDER } from "@repo/core/modules/tool/services/tool-folder-read/tool-folder-read.service";
import { ToolTaskService } from "@repo/core/modules/tool/services/tool-task/tool-task.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const HEAD = "HEAD";

interface ToolChange {
  changedInTask: boolean;
  inRepoAtStart: boolean | null;
  newInCheckout: boolean;
}

const UNPLACED: ToolChange = {
  changedInTask: false,
  inRepoAtStart: null,
  newInCheckout: false,
};

interface CommittedTool {
  root: string;
  commit: string;
  name: string;
}

export type ToolQuestionView = Omit<ToolQuestionResponseDto, "id" | "askedAt">;

@Injectable()
export class ToolQuestionViewService {
  public constructor(
    private readonly catalog: ToolCatalogService,
    private readonly approvals: ToolApprovalDomainService,
    private readonly headers: ToolHeaderDomainService,
    private readonly names: ToolNameDomainService,
    private readonly trust: TrustService,
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly tasks: ToolTaskService,
  ) {}

  public async of(input: ToolAskInput): Promise<ToolQuestionView | null> {
    const { callId, caller, place, question } = input;
    const placed = await this.catalog.toRun(place);
    if (placed?.tool.fingerprint !== question.fingerprint) {
      return null;
    }
    const ask = await this.askOf(input, placed);
    const { tool, root } = placed;
    const level = this.catalog.levelOf(root);
    return ask === null
      ? null
      : {
          callId,
          taskId: caller.taskId,
          caller,
          by: this.nameOf(caller),
          repoId: level === "personal" ? null : place.repoId,
          name: tool.name,
          level,
          file:
            level === "personal"
              ? shownPath({ path: placed.path, home: root })
              : `${TOOLS_FOLDER}/${tool.path}`,
          description: tool.header.description,
          fingerprint: tool.fingerprint,
          ask,
        };
  }

  public async authorOf(
    { ask, file, repoId }: ToolQuestionView,
    { worktree }: ToolPlaceRef,
  ): Promise<string | null> {
    if (ask.kind !== "trust" || ask.changedInTask || repoId === null) {
      return null;
    }
    const root = worktree ?? (await this.repos.get(repoId)).root;
    const last = await this.repos.lastChangeOf({
      root,
      path: file,
      commit: null,
    });
    return last?.author ?? null;
  }

  public requestOf({ name, ask }: ToolQuestionView): string {
    if (ask.kind === "trust") {
      return `Trust the ${ask.trust} tool ${name}?`;
    }
    return ask.kind === "confirm"
      ? `Run ${name}?`
      : `${name} needs ${ask.secret}.`;
  }

  private nameOf(caller: ToolAsker): string {
    return caller.kind === "agent" ? caller.agent : `/${caller.flow}`;
  }

  private async askOf(
    input: ToolAskInput,
    placed: PlacedTool,
  ): Promise<ToolAskResponseDto | null> {
    const { question, given, defaults, envFileUnreadable } = input;
    if (question.kind === "confirm") {
      return {
        kind: "confirm",
        confirm: question.confirm,
        by: input.stepConfirms ? "step" : "tool",
        given,
        defaults,
      };
    }
    if (question.kind === "secret") {
      return {
        kind: "secret",
        secret: question.secret,
        lookedIn:
          placed.repoRoot === null ? ["settings"] : ["settings", "env-file"],
        envFileUnreadable,
      };
    }
    return this.trustAskOf(input, placed);
  }

  private async trustAskOf(
    { caller, held, place }: ToolAskInput,
    placed: PlacedTool,
  ): Promise<ToolAskResponseDto | null> {
    const { root, tool } = placed;
    const script = this.approvals.scriptOf(tool.name);
    const content = this.approvals.textOf(tool, tool.helpers);
    const [{ question }, latest, change] = await Promise.all([
      this.trust.check({ root, script, content }),
      this.trust.latestOf({ root, script }),
      this.changeOf(placed, {
        taskId: caller.taskId,
        worktree: place.worktree,
      }),
    ]);
    if (question === null) {
      return null;
    }
    return {
      kind: "trust",
      trust: question.kind === "changed" ? "changed" : "new",
      language: tool.runner.language,
      content,
      diff: this.approvals.closed(question.diff),
      helpers: this.approvals.ownFilesIn(tool.helpers),
      loadsOutside: this.approvals.reachOf(tool).loadsOutside,
      secrets: tool.header.secrets,
      confirm: tool.header.confirm,
      before: held ?? this.versionOf(latest),
      ...change,
      changedBy: null,
      mayKeep: caller.kind === "agent",
    };
  }

  private versionOf(content: string | null): HeldVersion | null {
    if (content === null) {
      return null;
    }
    const { secrets, confirm } = this.headers.read(
      this.approvals.scriptIn(content),
    );
    return { secrets, confirm };
  }

  private async changeOf(
    { root, repoRoot, tool }: PlacedTool,
    { taskId, worktree }: { taskId: string; worktree: string | null },
  ): Promise<ToolChange> {
    if (this.catalog.levelOf(root) === "personal" || repoRoot === null) {
      return UNPLACED;
    }
    if (worktree === null || worktree === repoRoot) {
      return this.changeInCheckout(tool, { root: repoRoot, taskId });
    }
    const { startRef } = await this.worktrees.startOf(taskId);
    const start = await this.repos.startOf({
      root: repoRoot,
      worktree,
      startRef,
    });
    if (start === null) {
      return UNPLACED;
    }
    const [changed, inRepoAtStart] = await Promise.all([
      this.repos.changedFiles({
        root: worktree,
        commit: start,
        paths: [
          join(TOOLS_FOLDER, tool.path),
          ...this.approvals
            .ownFilesIn(tool.helpers)
            .map((helper) => join(TOOLS_FOLDER, helper)),
        ],
      }),
      this.isIn({ root: repoRoot, commit: start, name: tool.name }),
    ]);
    return {
      changedInTask: (changed?.size ?? 0) > 0,
      inRepoAtStart,
      newInCheckout: false,
    };
  }

  private async changeInCheckout(
    tool: ReadTool,
    { root, taskId }: { root: string; taskId: string },
  ): Promise<ToolChange> {
    const path = join(TOOLS_FOLDER, tool.path);
    const [startedAt, committed, changed] = await Promise.all([
      this.tasks.startedAt(taskId),
      this.repos.committedFiles({ root, folder: TOOLS_FOLDER }),
      this.repos.changedFiles({ root, commit: HEAD, paths: [path] }),
    ]);
    const isNew = committed?.has(tool.path) === false;
    const changedInTask =
      startedAt !== null &&
      tool.modifiedAt >= startedAt &&
      (isNew || changed?.has(path) === true);
    return {
      changedInTask,
      inRepoAtStart: null,
      newInCheckout: isNew && !changedInTask,
    };
  }

  private async isIn({
    root,
    commit,
    name,
  }: CommittedTool): Promise<boolean | null> {
    const found = await this.repos.baseFiles({
      root,
      commit,
      folder: TOOLS_FOLDER,
      keep: (path) => this.names.nameOf(path) === name,
      maxBytes: 0,
    });
    return (
      found?.some(
        ({ path, bytes }) =>
          this.names.extensionOf(path) !== null ||
          hasShebang(Buffer.from(bytes).toString("latin1")),
      ) ?? null
    );
  }
}
