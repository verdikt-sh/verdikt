import { Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import {
  type FoundSecret,
  FlowSecretService,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import type {
  OfferedTool,
  ToolConfirm,
  ToolLanguage,
  ToolVersion,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import type { ToolDiff } from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";
import { ToolTrustService } from "@repo/core/modules/tool/services/tool-trust/tool-trust.service";
import {
  type TrustQuestion,
  TrustService,
} from "@repo/core/modules/trust/trust.service";

export interface StartToolsInput {
  root: string;
  tools: readonly OfferedTool[];
  unreadable?: readonly string[];
}

export interface ToolStartQuestion {
  name: string;
  script: string;
  language: ToolLanguage | null;
  description: string | null;
  secrets: string[];
  confirm: ToolConfirm;
  helpers: string[];
  loadsOutside: boolean;
  reason: "new" | "changed";
  fingerprint: string;
  content: string;
  diff: ToolDiff | null;
  changedBy: string | null;
  changedAt: Date | null;
}

export type ShownTool = Pick<ToolVersion, "name" | "fingerprint">;

type LastChange = NonNullable<Awaited<ReturnType<RepoService["lastChangeOf"]>>>;

const AUTHORS_AT_ONCE = 8;
export const AUTHORS_WAIT_MS = 500;

@Injectable()
export class ToolStartService {
  public constructor(
    private readonly approvals: ToolApprovalDomainService,
    private readonly trust: TrustService,
    private readonly trusted: ToolTrustService,
    private readonly repos: RepoService,
    private readonly secrets: FlowSecretService,
  ) {}

  public async questionsOf({
    root,
    tools,
    unreadable = [],
  }: StartToolsInput): Promise<ToolStartQuestion[]> {
    const asked = tools.filter(
      ({ level, name, problem }) =>
        level === "project" && (problem === null || unreadable.includes(name)),
    );
    const states = await this.trust.statesOf({
      root,
      scripts: asked.map(({ name, fingerprint }) => ({
        script: this.approvals.scriptOf(name),
        fingerprint,
      })),
    });
    const untrusted = asked.filter(
      ({ name }) => states.get(this.approvals.scriptOf(name)) !== "trusted",
    );
    const answers = await this.trust.checkAll({
      root,
      scripts: untrusted.map(({ name, read }) => ({
        script: this.approvals.scriptOf(name),
        content: this.approvals.textOf(read, read.helpers),
      })),
    });
    const authors = await this.authorsOf(untrusted);
    return untrusted.flatMap((tool, index) => {
      const question = answers[index]?.question ?? null;
      return question === null
        ? []
        : [this.questionOf(tool, { question, change: authors.get(tool.name) })];
    });
  }

  public async approve(
    { root, tools }: StartToolsInput,
    shown: readonly ShownTool[],
  ): Promise<number> {
    const accepted = tools.filter(
      ({ level, name, fingerprint }) =>
        level === "project" &&
        shown.some(
          (one) => one.name === name && one.fingerprint === fingerprint,
        ),
    );
    await Promise.all(
      accepted.map(({ read }) => this.trusted.approve({ tool: read, root })),
    );
    return accepted.length;
  }

  public async secretsOf(
    { root, tools }: StartToolsInput,
    from: { taskId: string | null },
  ): Promise<FoundSecret[]> {
    const looked = await Promise.all(
      tools
        .filter(({ read }) => read.header.secrets.length > 0)
        .map(({ name, read }) =>
          this.secrets.lookupForTool({
            from,
            tool: name,
            repoRoot: root,
            names: read.header.secrets,
          }),
        ),
    );
    const found = new Map<string, FoundSecret>();
    for (const secret of looked.flatMap(({ secrets }) => secrets)) {
      if (found.get(secret.name)?.ready !== false) {
        found.set(secret.name, secret);
      }
    }
    return [...found.values()];
  }

  private async authorsOf(
    tools: readonly OfferedTool[],
  ): Promise<Map<string, LastChange>> {
    const found = new Map<string, LastChange>();
    const late = new AbortController();
    const timer = setTimeout(() => {
      late.abort();
    }, AUTHORS_WAIT_MS);
    const tooLate = new Promise<void>((resolve) => {
      late.signal.addEventListener("abort", () => {
        resolve();
      });
    });
    const search = inBatches(tools, {
      size: AUTHORS_AT_ONCE,
      signal: late.signal,
      map: async ({ name, at, files: [path = ""] }) => {
        const change = await this.repos.lastChangeOf({ ...at, path });
        if (change !== null) {
          found.set(name, change);
        }
      },
    });
    try {
      await Promise.race([search, tooLate]);
    } finally {
      clearTimeout(timer);
    }
    return new Map(found);
  }

  private questionOf(
    { name, read }: OfferedTool,
    {
      question,
      change = null,
    }: { question: TrustQuestion; change: LastChange | null | undefined },
  ): ToolStartQuestion {
    return {
      name,
      script: read.path,
      language: read.runner.language,
      description: read.header.description,
      secrets: read.header.secrets,
      confirm: read.header.confirm,
      helpers: this.approvals.ownFilesIn(read.helpers),
      loadsOutside: this.approvals.reachOf(read).loadsOutside,
      reason: question.kind === "changed" ? "changed" : "new",
      fingerprint: question.fingerprint,
      content: question.content,
      diff: this.approvals.closed(question.diff),
      changedBy: change?.author ?? null,
      changedAt: change?.at ?? null,
    };
  }
}
