import { Injectable } from "@nestjs/common";
import { DAY_MS } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";

export interface KeepingTerms {
  keep: boolean;
  maxAgeDays: number | null;
  afterArchiveDays: number | null;
  whenFull: "delete" | "stop";
}

export interface ServerRule extends KeepingTerms {
  pending: { effectiveAt: string; replaces: KeepingTerms } | null;
}

export interface KeptOnServer {
  sentAt: number;
  archivedAt: number;
  now: number;
  isRunningOut: boolean;
}

export interface ServerDeletion {
  isKept: boolean;
  at: number | null;
}

function earliest(days: readonly (number | null)[]): number | null {
  const known = days.filter((day) => day !== null);
  return known.length === 0 ? null : Math.min(...known);
}

function after(from: number, days: number | null): number | null {
  return days === null ? null : from + days * DAY_MS;
}

@Injectable()
export class ServerDeletionDomainService {
  public of(rules: readonly ServerRule[], item: KeptOnServer): ServerDeletion {
    const each = rules.map((rule) => this.under(rule, item));
    return {
      isKept: each.length > 0 && each.every(({ isKept }) => isKept),
      at: earliest(each.map(({ at }) => at)),
    };
  }

  public countsFromSending(rules: readonly ServerRule[]): boolean {
    return rules.some(
      ({ maxAgeDays, pending }) =>
        maxAgeDays !== null ||
        (pending !== null && pending.replaces.maxAgeDays !== null),
    );
  }

  private under(
    { pending, ...newest }: ServerRule,
    item: KeptOnServer,
  ): ServerDeletion {
    const isKept = newest.keep && (pending?.replaces.keep ?? true);
    if (pending === null) {
      return { isKept, at: this.dueUnder(newest, item) };
    }
    const from = Date.parse(pending.effectiveAt);
    const before = this.dueUnder(pending.replaces, item);
    const later = this.dueUnder(newest, item);
    return {
      isKept,
      at: earliest([
        before === null || before > from ? null : before,
        later === null ? null : Math.max(later, from),
      ]),
    };
  }

  private dueUnder(
    { maxAgeDays, afterArchiveDays, whenFull }: KeepingTerms,
    { sentAt, archivedAt, now, isRunningOut }: KeptOnServer,
  ): number | null {
    return earliest([
      after(sentAt, maxAgeDays),
      after(archivedAt, afterArchiveDays),
      isRunningOut && whenFull === "delete" ? now : null,
    ]);
  }
}
