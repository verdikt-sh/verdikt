import { Injectable } from "@nestjs/common";
import type {
  CopyAges,
  DocumentException,
  DocumentKeeping,
  DocumentKeepRules,
  DocumentStanding,
  KeepingRules,
  KeptDocument,
  KeptTask,
  MissingCopy,
} from "@repo/core/modules/team/domain/member-document-copy/document-keeping.types";

export const SMALL_DOCUMENT_BYTES = 1024 * 1024;

const DAY_MS = 24 * 60 * 60 * 1000;

const NOTHING_MOVES: DocumentKeepRules = {
  ahead: "none",
  documentDays: null,
  onArchive: null,
};

function daysAfter(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

function isAbout({ subject }: DocumentException, task: KeptTask): boolean {
  return subject.type === "member"
    ? subject.id === task.owner
    : subject.id === task.repoRemote || subject.id === task.repoName;
}

@Injectable()
export class DocumentKeepingDomainService {
  public keepingOf(
    document: KeptDocument,
    rules: KeepingRules,
  ): DocumentKeeping {
    return {
      ...(rules.byOrganisation.get(document.orgId) ?? NOTHING_MOVES),
      standing: this.standingOf(document, rules.exceptions),
      isPinned:
        rules.pinnedTasks.has(document.taskId) ||
        rules.pinnedDocuments.has(document.documentId),
      isPickedUp: rules.pickedUp.has(document.taskId),
    };
  }

  public isKept({ isPinned, standing }: DocumentKeeping): boolean {
    return isPinned || standing === "always-keep";
  }

  public comesAhead(
    { size, isReleased }: MissingCopy,
    keeping: DocumentKeeping,
  ): boolean {
    if (this.isKept(keeping)) {
      return true;
    }
    if (isReleased || keeping.standing === "never-ahead") {
      return false;
    }
    return (
      keeping.ahead === "all" ||
      (keeping.ahead === "small" && size <= SMALL_DOCUMENT_BYTES)
    );
  }

  public comesOnHover(keeping: DocumentKeeping): boolean {
    return this.isKept(keeping) || keeping.standing !== "never-ahead";
  }

  public leavesAt(
    { lastOpenedAt, archivedAt }: CopyAges,
    keeping: DocumentKeeping,
  ): Date | null {
    if (this.isKept(keeping)) {
      return null;
    }
    const { documentDays, onArchive, isPickedUp } = keeping;
    const ends = [
      documentDays === null || isPickedUp
        ? null
        : daysAfter(lastOpenedAt, documentDays),
      archivedAt === null || onArchive === null
        ? null
        : daysAfter(archivedAt, onArchive),
    ].filter((end) => end !== null);
    return (
      ends.toSorted((one, other) => one.getTime() - other.getTime())[0] ?? null
    );
  }

  public isLeaving(
    { now, ...ages }: CopyAges & { now: Date },
    keeping: DocumentKeeping,
  ): boolean {
    const at = this.leavesAt(ages, keeping);
    if (at === null) {
      return false;
    }
    return (
      at.getTime() <= now.getTime() ||
      (ages.archivedAt !== null && keeping.onArchive === 0)
    );
  }

  private standingOf(
    task: KeptTask,
    exceptions: readonly DocumentException[],
  ): DocumentStanding | null {
    if (exceptions.length === 0) {
      return null;
    }
    const acts = new Set(
      exceptions
        .filter((exception) => isAbout(exception, task))
        .map(({ act }) => act),
    );
    if (acts.has("always-keep")) {
      return "always-keep";
    }
    return acts.has("never-ahead") ? "never-ahead" : null;
  }
}
