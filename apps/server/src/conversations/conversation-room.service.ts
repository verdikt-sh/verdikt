import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { ConversationPruningService } from "~/conversations/conversation-pruning.service";
import { type PolicyInForce, STORAGE_PRUNED } from "~/storage/storage.service";

export interface ArrivedChunk {
  copyId: string;
  storedSize: number;
  policy: PolicyInForce;
}

interface Room extends ArrivedChunk {
  maxBytes: number;
  margin: number;
}

interface LowestTotal {
  maxBytes: number;
  bytes: number;
}

const MARGIN_SHARE = 0.01;

const LONGEST_WAIT_MS = 2_000;

const OUTRUN_SHARE = 0.05;

const LEAST_OUTRUN_BYTES = 64 * 1_048_576;

function marginOf(maxBytes: number): number {
  return Math.floor(maxBytes * MARGIN_SHARE);
}

async function withinTheWait(work: Promise<void>): Promise<void> {
  const late = Promise.withResolvers<void>();
  const timer = setTimeout(late.resolve, LONGEST_WAIT_MS);
  try {
    await Promise.race([work, late.promise]);
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class ConversationRoomService implements BeforeApplicationShutdown {
  #freeing: Promise<void> | null = null;

  #owed = 0;

  #last: Room | null = null;

  #lowest: LowestTotal | null = null;

  #isOutrun = false;

  readonly #stopping = new AbortController();

  public constructor(
    @Inject(ConversationPruningService)
    private readonly pruning: Pick<
      ConversationPruningService,
      "countBytes" | "freeRoom"
    >,
    @Inject(LoggingService)
    private readonly logger: Pick<LoggingService, "info" | "warn">,
  ) {}

  public async beforeApplicationShutdown(): Promise<void> {
    this.#stopping.abort();
    await this.#freeing;
    if (this.#last !== null && this.#owed > 0) {
      await this.free(this.#last);
    }
  }

  public async takes(arriving: ArrivedChunk): Promise<boolean> {
    const { maxBytes } = arriving.policy;
    if (!this.#isOutrun || maxBytes === null) {
      return true;
    }
    this.#isOutrun = this.outruns(await this.pruning.countBytes(), maxBytes);
    if (this.#isOutrun) {
      void this.free({ ...arriving, maxBytes, margin: marginOf(maxBytes) });
    }
    return !this.#isOutrun;
  }

  public async makeRoom(arrived: ArrivedChunk): Promise<void> {
    const { maxBytes, confirmed } = arrived.policy;
    if (maxBytes === null) {
      return;
    }
    try {
      const total = await this.pruning.countBytes();
      this.#isOutrun = this.outruns(total, maxBytes);
      const over = total - maxBytes;
      if (over > 0) {
        const room = { ...arrived, maxBytes, margin: marginOf(maxBytes) };
        await withinTheWait(
          confirmed ? this.goBackUnder(room, over) : this.payFor(room),
        );
      }
    } catch (error) {
      this.warn(error);
    }
  }

  private outruns(total: number, maxBytes: number): boolean {
    const known = this.#lowest?.maxBytes === maxBytes ? this.#lowest : null;
    const bytes = Math.min(total, known?.bytes ?? total);
    this.#lowest = { maxBytes, bytes };
    const allowed = Math.max(maxBytes * OUTRUN_SHARE, LEAST_OUTRUN_BYTES);
    return total > Math.max(bytes, maxBytes) + allowed;
  }

  private async goBackUnder(room: Room, over: number): Promise<void> {
    const isUnderWay = this.#freeing !== null;
    const freeing = this.free(room);
    if (over <= room.margin) {
      return;
    }
    await freeing;
    const isStillOver =
      isUnderWay &&
      (await this.pruning.countBytes()) > room.maxBytes + room.margin;
    if (isStillOver) {
      await this.free(room);
    }
  }

  private async payFor(room: Room): Promise<void> {
    this.#owed += room.storedSize;
    this.#last = room;
    if (this.#owed <= room.margin) {
      return;
    }
    const isUnderWay = this.#freeing !== null;
    const isTooMuch = this.#owed > 2 * room.margin;
    const freeing = this.free(room);
    if (!isTooMuch) {
      return;
    }
    await freeing;
    if (isUnderWay && this.#owed > 2 * room.margin) {
      await this.free(room);
    }
  }

  private free(room: Room): Promise<void> {
    this.#freeing ??= this.freeOnce(room)
      .catch((error: unknown) => {
        this.warn(error);
      })
      .finally(() => {
        this.#freeing = null;
      });
    return this.#freeing;
  }

  private async freeOnce(room: Room): Promise<void> {
    const {
      copyId,
      policy: { confirmed, grant },
      maxBytes,
      margin,
    } = room;
    const budget = confirmed ? null : this.#owed;
    this.#owed -= budget ?? 0;
    const { bytes, count, failures } = await this.pruning.freeRoom({
      downTo: confirmed ? maxBytes - margin : maxBytes,
      newestCopyId: copyId,
      budget,
      grant,
      signal: confirmed ? this.#stopping.signal : null,
    });
    if (count > 0) {
      this.logger.info(STORAGE_PRUNED, {
        kind: "conversations",
        rows: count,
        bytes,
      });
    }
    if (budget !== null) {
      this.#owed += budget - bytes;
    }
    for (const failure of failures) {
      this.warn(failure);
    }
  }

  private warn(error: unknown): void {
    this.logger.warn("the oldest conversations could not be pruned", {
      err: error,
    });
  }
}
