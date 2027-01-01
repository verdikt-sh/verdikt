import { Injectable } from "@nestjs/common";
import { InFlight } from "@repo/core/libs/async/in-flight";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { MemberDocumentUnavailableException } from "@repo/core/modules/team/domain/member-document/member-document.exceptions";
import { DocumentKeepingDomainService } from "@repo/core/modules/team/domain/services/document-keeping/document-keeping.domain-service";
import { MemberDocumentChangesService } from "@repo/core/modules/team/services/member-document-changes/member-document-changes.service";
import {
  type DueMemberDocument,
  DueMemberDocumentsService,
} from "@repo/core/modules/team/services/member-document-copy/due-member-documents.service";
import { MemberDocumentRulesService } from "@repo/core/modules/team/services/member-document-rules/member-document-rules.service";
import { MemberDocumentLoadsService } from "@repo/core/modules/team/services/member-document-states/member-document-loads.service";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";
import { MemberMirrorService } from "@repo/core/modules/team/services/member-mirror/member-mirror.service";

export interface WarmTaskInput {
  taskId: string;
}

export interface WarmTaskOptions {
  signal?: AbortSignal | undefined;
}

export interface WarmedTask {
  downloaded: number;
  away: number;
}

type Asked = "hover" | "open";

interface Warming {
  readonly left: AbortController;
  readonly work: Promise<void>;
  readonly warmed: WarmedTask;
  callers: number;
}

interface Hovered {
  readonly taskId: string;
  readonly left: AbortController;
}

interface Download {
  taskId: string;
  asked: Asked;
  warmed: WarmedTask;
  left: AbortController;
}

const DOWNLOADS_AT_ONCE = 2;

function keyOf(taskId: string, asked: Asked): string {
  return `${asked}/${taskId}`;
}

@Injectable()
export class MemberTaskWarmingService {
  readonly #warming = new Map<string, Warming>();
  readonly #downloads = new InFlight();
  #hovered: Hovered | null = null;
  private readonly logger: LoggerPort;

  public constructor(
    private readonly mirror: MemberMirrorService,
    private readonly due: DueMemberDocumentsService,
    private readonly rules: MemberDocumentRulesService,
    private readonly keeping: DocumentKeepingDomainService,
    private readonly documents: MemberDocumentService,
    private readonly loads: MemberDocumentLoadsService,
    private readonly changes: MemberDocumentChangesService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
  }

  public settled(): Promise<void> {
    return this.#downloads.settled();
  }

  public async onHover({ taskId }: WarmTaskInput): Promise<WarmedTask> {
    if (this.#hovered?.taskId !== taskId) {
      this.#hovered?.left.abort();
      this.#hovered = { taskId, left: new AbortController() };
    }
    const hovered = this.#hovered;
    try {
      return await this.warm(
        { taskId, asked: "hover" },
        { signal: hovered.left.signal },
      );
    } finally {
      if (this.#hovered === hovered) {
        this.#hovered = null;
      }
    }
  }

  public onOpen(
    { taskId }: WarmTaskInput,
    options: WarmTaskOptions = {},
  ): Promise<WarmedTask> {
    return this.warm({ taskId, asked: "open" }, options);
  }

  private async warm(
    { taskId, asked }: WarmTaskInput & { asked: Asked },
    { signal }: WarmTaskOptions,
  ): Promise<WarmedTask> {
    if (signal?.aborted === true) {
      return { downloaded: 0, away: 0 };
    }
    const key = keyOf(taskId, asked);
    const warming = this.#warming.get(key) ?? this.start(taskId, asked);
    warming.callers += 1;
    try {
      await Promise.race([warming.work, leftOf(signal)]);
    } finally {
      warming.callers -= 1;
      if (warming.callers === 0) {
        warming.left.abort();
        if (this.#warming.get(key) === warming) {
          this.#warming.delete(key);
        }
      }
    }
    return { ...warming.warmed };
  }

  private start(taskId: string, asked: Asked): Warming {
    const left = new AbortController();
    const warmed = { downloaded: 0, away: 0 };
    const work = this.#downloads
      .track(() => this.download({ taskId, asked, warmed, left }))
      .catch((error: unknown) => {
        this.logger.warn("the documents of a member task could not be warmed", {
          err: error,
          taskId,
        });
      });
    const warming = { left, work, warmed, callers: 0 };
    this.#warming.set(keyOf(taskId, asked), warming);
    return warming;
  }

  private async download({
    taskId,
    asked,
    warmed,
    left,
  }: Download): Promise<void> {
    const due = await this.wanted(taskId, asked);
    if (due.length === 0) {
      return;
    }
    warmed.away = due.length;
    const waiting = new Map(
      due.map(({ document }) => [document.id, this.loads.begin(document.id)]),
    );
    this.changes.moved(taskId);
    const queue = due.values();
    const downloadNext = async (): Promise<void> => {
      for (const next of queue) {
        await this.documents.settled();
        if (left.signal.aborted) {
          return;
        }
        const outcome = await this.kept(next);
        waiting.get(next.document.id)?.();
        if (outcome === "kept") {
          warmed.downloaded += 1;
          warmed.away -= 1;
        } else if (outcome === "stopped") {
          left.abort();
        }
      }
    };
    try {
      await Promise.all(
        Array.from({ length: DOWNLOADS_AT_ONCE }, () => downloadNext()),
      );
    } finally {
      for (const over of waiting.values()) {
        over();
      }
      this.changes.moved(taskId);
    }
  }

  private async kept(
    next: DueMemberDocument,
  ): Promise<"kept" | "skipped" | "stopped"> {
    try {
      const outcome = await this.documents.keep({ ...next, isAsked: true });
      return outcome === "write-failed" || outcome === "no-room"
        ? "stopped"
        : outcome;
    } catch (error) {
      if (error instanceof MemberDocumentUnavailableException) {
        return "stopped";
      }
      this.logger.warn("a member document could not be copied", {
        err: error,
        documentId: next.document.id,
      });
      return "skipped";
    }
  }

  private async wanted(
    taskId: string,
    asked: Asked,
  ): Promise<DueMemberDocument[]> {
    const rules = await this.rules.read(await this.mirror.organisations());
    if (asked === "hover" && !rules.loadOnHover) {
      return [];
    }
    const due = await this.due.findDue({
      taskId,
      isWanted: (document) =>
        asked === "open" ||
        this.keeping.comesOnHover(this.keeping.keepingOf(document, rules)),
    });
    return due.toSorted(
      (one, other) => one.document.size - other.document.size,
    );
  }
}
