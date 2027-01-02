import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { AccountsService } from "~/accounts/accounts.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import {
  type HoldToOpen,
  STORAGE_HOLD_REPOSITORY,
  type StorageHoldRepositoryPort,
} from "~/storage/database/storage-hold.repository.port";
import { dayOf } from "~/storage/domain/storage-growth/storage-growth";
import { DELETION_DELAY_MS } from "~/storage/domain/storage-policy";

const MARKS_KEPT = 400;

const MARKS_AHEAD = 3;

const ONE_HOLD_PER_MS = 30 * 86_400_000;

const MARK = new TextEncoder().encode("restore mark");

@Injectable()
export class StorageHoldService {
  #markedOn: string | null = null;

  #markToKeep: number | null = null;

  #marksRead = false;

  #appSeen = false;

  public constructor(
    @Inject(STORAGE_HOLD_REPOSITORY)
    private readonly holds: StorageHoldRepositoryPort,
    @Inject(BlobStoreService)
    private readonly blobs: Pick<BlobStoreService, "has" | "put" | "delete">,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    @Inject(LoggingService)
    private readonly logger: Pick<LoggingService, "warn">,
  ) {}

  public async start(): Promise<void> {
    await this.mark();
  }

  public async noteRestore(): Promise<boolean> {
    return this.openHold({
      unlessHeldSince: new Date(this.clock.now().getTime() - ONE_HOLD_PER_MS),
    });
  }

  public noteApp(): void {
    this.#appSeen = true;
  }

  public async isHeld(): Promise<boolean> {
    return (
      !this.#appSeen ||
      !(await this.hasReadMarks()) ||
      (await this.heldUntil()) !== null
    );
  }

  public async heldUntil(): Promise<Date | null> {
    const { heldUntil } = await this.holds.find(this.accounts.organizationId());
    return heldUntil !== null && heldUntil > this.clock.now()
      ? heldUntil
      : null;
  }

  public async markToday(): Promise<void> {
    if (this.#markedOn !== dayOf(this.clock.now())) {
      await this.mark();
    }
  }

  public async mark(): Promise<void> {
    if (!(await this.hasReadMarks())) {
      return;
    }
    const organizationId = this.accounts.organizationId();
    try {
      const mark =
        this.#markToKeep ?? (await this.holds.nextMark(organizationId));
      this.#markToKeep = mark;
      await this.blobs.put({ key: this.keyOf(mark), bytes: MARK });
      this.#markToKeep = null;
      this.#markedOn = dayOf(this.clock.now());
      if (mark > MARKS_KEPT) {
        await this.blobs.delete(this.keyOf(mark - MARKS_KEPT));
      }
    } catch (error) {
      this.logger.warn("a mark of a restore could not be kept", {
        err: error,
      });
    }
  }

  private async hasReadMarks(): Promise<boolean> {
    if (this.#marksRead) {
      return true;
    }
    try {
      const last = await this.lastMarkAhead();
      if (last !== null) {
        await this.openHold({ unlessHeldSince: null });
        await this.holds.raiseMark(this.accounts.organizationId(), last);
      }
      this.#marksRead = true;
    } catch (error) {
      this.logger.warn(
        "the marks of a restore could not be read, so nothing is deleted until they are",
        { err: error },
      );
    }
    return this.#marksRead;
  }

  private async openHold({
    unlessHeldSince,
  }: Pick<HoldToOpen, "unlessHeldSince">): Promise<boolean> {
    const now = this.clock.now();
    const isOpened = await this.holds.open({
      organizationId: this.accounts.organizationId(),
      since: now,
      until: new Date(now.getTime() + DELETION_DELAY_MS),
      unlessHeldSince,
    });
    if (isOpened) {
      this.logger.warn(
        "this server went back in time, so it deletes nothing for 7 days",
      );
    }
    return isOpened;
  }

  private async lastMarkAhead(): Promise<number | null> {
    const organizationId = this.accounts.organizationId();
    const { mark } = await this.holds.find(organizationId);
    const ahead = await this.nextKept(mark);
    if (ahead === null) {
      return null;
    }
    if ((await this.holds.find(organizationId)).mark !== mark) {
      return this.lastMarkAhead();
    }
    let last = ahead;
    let next = await this.nextKept(last);
    while (next !== null) {
      last = next;
      next = await this.nextKept(last);
    }
    return last;
  }

  private async nextKept(mark: number): Promise<number | null> {
    const next = Array.from(
      { length: MARKS_AHEAD },
      (_, index) => mark + index + 1,
    );
    const kept = await Promise.all(
      next.map((ahead) => this.blobs.has(this.keyOf(ahead))),
    );
    return next.findLast((_, index) => kept[index] === true) ?? null;
  }

  private keyOf(mark: number): string {
    return `restore-marks/${this.accounts.organizationId()}/${String(mark)}`;
  }
}
