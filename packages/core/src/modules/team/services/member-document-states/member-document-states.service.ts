import { Inject, Injectable } from "@nestjs/common";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import type {
  CardDocuments,
  MemberDocumentCopyState,
} from "@repo/core/modules/team/domain/board/board.types";
import type {
  KeepingRules,
  KeptTask,
} from "@repo/core/modules/team/domain/member-document-copy/document-keeping.types";
import { DocumentKeepingDomainService } from "@repo/core/modules/team/domain/services/document-keeping/document-keeping.domain-service";
import { openedAtOf } from "@repo/core/modules/team/mappers/member-document-copy.mapper";
import { MemberDocumentRulesService } from "@repo/core/modules/team/services/member-document-rules/member-document-rules.service";
import { MemberDocumentLoadsService } from "@repo/core/modules/team/services/member-document-states/member-document-loads.service";

export interface AskedTask extends KeptTask {
  archivedAt: Date | null;
}

export interface AskedDocument {
  id: string;
  taskId: string;
  path: string;
  contentHash: string;
  size: number;
}

export interface AskedStates {
  orgId: string;
  taskIds: readonly string[] | null;
  tasks: readonly AskedTask[];
  documents: readonly AskedDocument[];
}

interface HeldCopy {
  contentHash: string;
  lastOpenedAt: Date;
}

interface PresentDocument extends MemberDocumentCopyState {
  size: number;
}

interface Placed {
  task: AskedTask;
  copy: HeldCopy | null;
  rules: KeepingRules;
}

function placeOf(taskId: string, path: string): string {
  return `${taskId}/${path}`;
}

function earliest(one: Date | null, other: Date | null): Date | null {
  if (one === null || other === null) {
    return one ?? other;
  }
  return one.getTime() <= other.getTime() ? one : other;
}

function withDocument(
  shown: CardDocuments | undefined,
  { size, isAway, isLoading, keptUntil, isPinned }: PresentDocument,
): CardDocuments {
  return {
    count: (shown?.count ?? 0) + 1,
    awayBytes: (shown?.awayBytes ?? 0) + (isAway ? size : 0),
    isLoading: (shown?.isLoading ?? false) || isLoading,
    keptUntil: earliest(shown?.keptUntil ?? null, keptUntil),
    isPinned: (shown?.isPinned ?? true) && isPinned,
  };
}

@Injectable()
export class MemberDocumentStatesService {
  public constructor(
    @Inject(TEAM_DB) private readonly db: TeamDb,
    private readonly rules: MemberDocumentRulesService,
    private readonly keeping: DocumentKeepingDomainService,
    private readonly loads: MemberDocumentLoadsService,
  ) {}

  public async copyStates({
    orgId,
    taskIds,
    tasks,
    documents,
  }: AskedStates): Promise<Map<string, MemberDocumentCopyState>> {
    const [rules, copies] = await Promise.all([
      this.rules.read([orgId]),
      this.copiesOf(orgId, taskIds),
    ]);
    const byId = new Map(tasks.map((task) => [task.taskId, task]));
    const copyStates = new Map<string, MemberDocumentCopyState>();
    for (const document of documents) {
      const task = byId.get(document.taskId);
      if (task !== undefined) {
        const copy =
          copies.get(placeOf(document.taskId, document.path)) ?? null;
        copyStates.set(
          document.id,
          this.copyStateOf(document, { task, copy, rules }),
        );
      }
    }
    return copyStates;
  }

  public async onCards(
    asked: AskedStates,
  ): Promise<Map<string, CardDocuments>> {
    const copyStates = await this.copyStates(asked);
    const cards = new Map<string, CardDocuments>();
    for (const document of asked.documents) {
      const copyState = copyStates.get(document.id);
      if (copyState !== undefined) {
        cards.set(
          document.taskId,
          withDocument(cards.get(document.taskId), {
            ...copyState,
            size: document.size,
          }),
        );
      }
    }
    return cards;
  }

  private copyStateOf(
    document: AskedDocument,
    { task, copy, rules }: Placed,
  ): MemberDocumentCopyState {
    const keeping = this.keeping.keepingOf(
      { ...task, documentId: document.id },
      rules,
    );
    const { isPinned } = keeping;
    if (copy?.contentHash === document.contentHash) {
      return {
        isAway: false,
        isLoading: false,
        keptUntil: this.keeping.leavesAt(
          { lastOpenedAt: copy.lastOpenedAt, archivedAt: task.archivedAt },
          keeping,
        ),
        isPinned,
      };
    }
    return {
      isAway: true,
      isLoading: this.loads.isLoading(document.id),
      keptUntil: null,
      isPinned,
    };
  }

  private async copiesOf(
    orgId: string,
    taskIds: readonly string[] | null,
  ): Promise<Map<string, HeldCopy>> {
    const rows = await this.db
      .selectFrom("member_document_copy")
      .select([
        "task_id",
        "path",
        "content_hash",
        "copied_at",
        "last_opened_at",
      ])
      .where("org_id", "=", orgId)
      .$if(taskIds !== null, (query) =>
        query.where("task_id", "in", taskIds ?? []),
      )
      .execute();
    return new Map(
      rows.map((row) => [
        placeOf(row.task_id, row.path),
        {
          contentHash: row.content_hash,
          lastOpenedAt: openedAtOf(row),
        },
      ]),
    );
  }
}
