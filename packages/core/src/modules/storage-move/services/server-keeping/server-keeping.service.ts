import { isDeepStrictEqual } from "node:util";

import { Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  DeviceStorageService,
  type KnownServerKeeps,
  type ServerKeepRule,
} from "@repo/core/modules/device-storage/device-storage.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerTooOldException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  type ServerDeletion,
  ServerDeletionDomainService,
} from "@repo/core/modules/storage-move/domain/services/server-deletion/server-deletion.domain-service";
import type {
  StoragePolicies,
  StorageStatus,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";

const FRESH_MS = 10_000;

const SHOWN_FRESH_MS = 600_000;

export type KeptKind = "conversations" | "documents";

export interface KeepingAsked {
  orgId: string;
  kind: KeptKind;
  sentAt: () => Promise<Date | "unreachable" | null>;
  archivedAt: Date | null;
}

export interface KeepingAnswer extends ServerDeletion {
  isReachable: boolean;
  now: Date;
}

interface Told {
  policies: StoragePolicies;
  status: StorageStatus;
  readAt: number;
}

interface Shown extends KnownServerKeeps {
  askedAt: number;
}

function isShown(kind: string): kind is KeptKind {
  return kind === "conversations" || kind === "documents";
}

function shownOf({ kinds, limit }: StoragePolicies): ServerKeepRule[] {
  return kinds.flatMap(({ kind, pending, ...rule }) =>
    isShown(kind)
      ? [
          {
            kind,
            isKept: rule.keep,
            days: rule.maxAgeDays,
            daysAfterArchive: rule.afterArchiveDays,
            maxBytes: rule.maxBytes,
            hasTotalLimit: limit.maxBytes !== null,
            whenFull: rule.whenFull,
            startsAt: pending === null ? null : Date.parse(pending.effectiveAt),
          },
        ]
      : [],
  );
}

@Injectable()
export class ServerKeepingService implements OnModuleInit {
  private readonly logger: LoggerPort;
  private readonly shown = new Map<string, Shown>();
  private readonly told = new Map<string, Promise<Told | null>>();

  public constructor(
    private readonly server: ServerService,
    private readonly deletions: ServerDeletionDomainService,
    private readonly clock: ClockService,
    private readonly storage: DeviceStorageService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "storage-move" });
  }

  public async of({
    orgId,
    kind,
    sentAt,
    archivedAt,
  }: KeepingAsked): Promise<KeepingAnswer> {
    const local = this.clock.now();
    if ((await this.server.connection(orgId))?.link !== "reachable") {
      return { isReachable: false, isKept: false, at: null, now: local };
    }
    const told = await this.toldBy(orgId);
    if (told === null) {
      return { isReachable: false, isKept: false, at: null, now: local };
    }
    if (told === "too-old") {
      return { isReachable: true, isKept: false, at: null, now: local };
    }
    const { policies, status } = told;
    const now = new Date(policies.now);
    const rules = policies.kinds.filter((rule) => rule.kind === kind);
    const sent = this.deletions.countsFromSending(rules)
      ? await sentAt()
      : null;
    if (sent === "unreachable") {
      return { isReachable: false, isKept: false, at: null, now: local };
    }
    const deletion = this.deletions.of(rules, {
      sentAt: (sent ?? archivedAt ?? new Date(0)).getTime(),
      archivedAt: (archivedAt ?? new Date(0)).getTime(),
      now: now.getTime(),
      isRunningOut: status.runningOut,
    });
    return { isReachable: true, now, ...deletion };
  }

  public onModuleInit(): void {
    this.storage.serverKeepsWith((orgId) => this.known(orgId));
  }

  private known(orgId: string): KnownServerKeeps {
    const shown = this.shown.get(orgId) ?? null;
    const { rules, isUnread } = shown ?? { rules: null, isUnread: false };
    if (shown === null || performance.now() - shown.askedAt > SHOWN_FRESH_MS) {
      this.shown.set(orgId, { rules, isUnread, askedAt: performance.now() });
      void this.showAgain(orgId, { rules, isUnread });
    }
    return { rules, isUnread };
  }

  private async showAgain(
    orgId: string,
    before: KnownServerKeeps,
  ): Promise<void> {
    const now = await this.readKeeps(orgId, before);
    this.shown.set(orgId, { ...now, askedAt: performance.now() });
    if (!isDeepStrictEqual(now, before)) {
      this.storage.changed("choices");
    }
  }

  private async readKeeps(
    orgId: string,
    { rules }: KnownServerKeeps,
  ): Promise<KnownServerKeeps> {
    const isReachable =
      (await this.server.connection(orgId))?.link === "reachable";
    const told = isReachable ? await this.toldBy(orgId) : null;
    return told === null || told === "too-old"
      ? { rules, isUnread: true }
      : { rules: shownOf(told.policies), isUnread: false };
  }

  private async toldBy(orgId: string): Promise<Told | "too-old" | null> {
    try {
      const known = (await this.told.get(orgId)) ?? null;
      if (known !== null && performance.now() - known.readAt < FRESH_MS) {
        return known;
      }
      const asked = this.ask(orgId);
      this.told.set(orgId, asked);
      return await asked;
    } catch (error) {
      this.told.delete(orgId);
      if (error instanceof ServerTooOldException) {
        return "too-old";
      }
      this.logger.info("the server did not say how long it keeps things", {
        orgId,
        err: error,
      });
      return null;
    }
  }

  private async ask(orgId: string): Promise<Told> {
    const readAt = performance.now();
    const [policies, status] = await Promise.all([
      this.server.offered.storage<StoragePolicies>({
        orgId,
        needsPolicies: true,
        send: (port, session) => port.policies(session),
        refusals: {},
      }),
      this.server.offered.storage<StorageStatus>({
        orgId,
        needsPolicies: true,
        send: (port, session) => port.status(session),
        refusals: {},
      }),
    ]);
    return { policies, status, readAt };
  }
}
