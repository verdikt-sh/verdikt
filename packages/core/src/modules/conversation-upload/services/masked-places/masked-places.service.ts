import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { inTime } from "@repo/core/libs/async/in-time";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { LruMap } from "@repo/core/libs/cache/lru-map";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  CONVERSATION_FILE_PORT,
  type ConversationFilePort,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import {
  MASKED_PLACES_REPOSITORY,
  type MaskedPlacesRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/masked-places/masked-places.repository.port";
import { MaskedPlacesAggregate } from "@repo/core/modules/conversation-upload/domain/masked-places/masked-places.aggregate";
import type {
  MaskedPlace,
  SearchedSecrets,
} from "@repo/core/modules/conversation-upload/domain/masked-places/masked-places.types";
import {
  MaskedPlaceDomainService,
  type PlaceSearch,
} from "@repo/core/modules/conversation-upload/domain/services/masked-place/masked-place.domain-service";
import { SideSecretService } from "@repo/core/modules/conversation-upload/services/side-secret/side-secret.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  KeptSideFile,
  KeptWhole,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import { SessionService } from "@repo/core/modules/session/session.service";

const PIECE_BYTES = 1024 * 1024;

const LOOKS_AT_ONCE = 16;

export const SEEN_AT_MOST = 128;

const SHUTDOWN_WAIT_MS = 1000;

export interface PlacedConversation {
  sessionId: string;
  conversationId: string;
  file: string;
}

interface Seen {
  places: MaskedPlacesAggregate;
  numbers: Map<string, number>;
  beside: Map<string, { hash: string; secrets: SearchedSecrets }>;
}

function latin1Of(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("latin1");
}

@EventsHandler(ConversationKeptEvent)
@Injectable()
export class MaskedPlacesService
  implements IEventHandler<ConversationKeptEvent>, BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;
  private readonly turns = new KeyedQueue();
  private readonly seen = new LruMap<Seen>(SEEN_AT_MOST);
  private readonly mains = new LruMap<PlaceSearch>(SEEN_AT_MOST);
  private readonly startedAt: Date;

  public constructor(
    @Inject(MASKED_PLACES_REPOSITORY)
    private readonly repository: MaskedPlacesRepositoryPort,
    @Inject(CONVERSATION_FILE_PORT)
    private readonly files: ConversationFilePort,
    private readonly place: MaskedPlaceDomainService,
    private readonly databases: SideSecretService,
    private readonly secrets: FlowSecretService,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-masked-places" });
    this.startedAt = clock.now();
  }

  public async handle({
    sessionId,
    conversationId,
    conversationFile: file,
  }: ConversationKeptEvent): Promise<void> {
    await this.recorded({ sessionId, conversationId, file }, { beside: true });
  }

  public async beforeApplicationShutdown(): Promise<void> {
    const recording = this.recordedAtQuit().catch((error: unknown) => {
      this.logger.warn(
        "the masked places of the last conversations could not be recorded",
        { err: error },
      );
    });
    await inTime(recording, SHUTDOWN_WAIT_MS);
  }

  private async recordedAtQuit(): Promise<void> {
    if (this.secrets.fleeting.known().longestForm === 0) {
      return;
    }
    const changed = await this.sessions
      .conversationHistory()
      .changedSince(this.startedAt);
    const latestFirst = changed.toSorted(
      (one, other) => other.changedAt.getTime() - one.changedAt.getTime(),
    );
    await inBatches(latestFirst, {
      size: LOOKS_AT_ONCE,
      map: async ({ sessionId, conversationId, conversationFile: file }) => {
        if (file !== null) {
          await this.recorded(
            { sessionId, conversationId, file },
            { beside: false },
          );
        }
      },
    });
  }

  public recall(
    conversation: PlacedConversation,
    { beside }: { beside: boolean },
  ): Promise<"known" | "lost"> {
    const { conversationId, sessionId } = conversation;
    return this.turns.run(conversationId, () =>
      this.sessions.kept.hold(sessionId, async () => {
        const seen =
          this.seen.get(conversationId) ?? (await this.recalled(conversation));
        if (seen === null) {
          this.logger.warn(
            "a conversation holds a secret Verdikt no longer knows, and stays on this device",
            { conversationId },
          );
          return "lost";
        }
        this.seen.set(conversationId, { value: seen, size: 1 });
        await this.look(conversation, { seen, beside });
        return "known";
      }),
    );
  }

  public async mayBeIn(sessionIds: readonly string[]): Promise<boolean> {
    if (sessionIds.length === 0) {
      return false;
    }
    const mask = await this.secrets.byteMask();
    if (mask === null || mask.reach > 0) {
      return true;
    }
    const recorded = new Set(
      (await this.repository.findAll()).map(({ id }) => id),
    );
    const holding = await inBatches(sessionIds, {
      size: LOOKS_AT_ONCE,
      map: async (sessionId) => {
        const whose = await this.sessions.kept.whoseIs(sessionId);
        return whose !== null && recorded.has(whose.conversationId);
      },
    });
    return holding.includes(true);
  }

  public async isHeldBack(
    conversationId: string,
    database: string,
  ): Promise<boolean> {
    const places =
      this.seen.get(conversationId)?.places ??
      (await this.repository.getById(conversationId));
    return places?.databases.includes(database) === true;
  }

  private async recorded(
    conversation: PlacedConversation,
    asked: { beside: boolean },
  ): Promise<void> {
    try {
      await this.recall(conversation, asked);
    } catch (error) {
      this.logger.warn(
        "where the secrets of a conversation are could not be recorded",
        { conversationId: conversation.conversationId, err: error },
      );
    }
  }

  private async recalled(
    conversation: PlacedConversation,
  ): Promise<Seen | null> {
    const { conversationId } = conversation;
    const places =
      (await this.repository.getById(conversationId)) ??
      MaskedPlacesAggregate.of(conversationId, this.clock.now());
    const numbers = new Map<string, number>();
    const values: Uint8Array[] = [];
    const kept =
      places.files.length === 0
        ? null
        : await this.sessions.kept.whole(conversation);
    for (const file of places.files) {
      for (const { secret, value } of [
        ...(file.path === null
          ? await this.inAgentFile(conversation.file, file.places)
          : []),
        ...(await this.inCopy(conversation.sessionId, { kept, file })),
      ]) {
        numbers.set(latin1Of(value), secret);
        if (!this.place.isMasked(value)) {
          values.push(value);
        }
      }
    }
    const known = new Set(numbers.values());
    if ([...places.secrets].some((secret) => !known.has(secret))) {
      return null;
    }
    if (values.length > 0) {
      this.secrets.fleeting.remember(values);
    }
    return { places, numbers, beside: new Map() };
  }

  private async inAgentFile(
    file: string,
    places: readonly MaskedPlace[],
  ): Promise<{ secret: number; value: Uint8Array }[]> {
    const size = await this.files.size(file);
    const found: { secret: number; value: Uint8Array }[] = [];
    for (const place of size === null ? [] : places) {
      const { before, end, secret } = place;
      const bytes = await this.files.read(file, {
        start: before.start,
        length: end - before.start,
      });
      const value = this.place.secretAt(place, { bytes, size: size ?? 0 });
      if (value !== null) {
        found.push({ secret, value });
      }
    }
    return found;
  }

  private async inCopy(
    sessionId: string,
    {
      kept,
      file: { path, places },
    }: {
      kept: KeptWhole | null;
      file: { path: string | null; places: readonly MaskedPlace[] };
    },
  ): Promise<{ secret: number; value: Uint8Array }[]> {
    const size =
      path === null
        ? kept?.bytes
        : kept?.files.find((file) => file.path === path)?.bytes;
    if (kept === null || size === undefined) {
      return [];
    }
    const last = Math.max(...places.map(({ end }) => end));
    const parts = new Map<MaskedPlace, Uint8Array[]>();
    let start = 0;
    for await (const piece of this.sessions.kept.read(sessionId, {
      copy: kept.copy,
      path,
    })) {
      const end = start + piece.length;
      for (const place of places) {
        if (place.before.start < end && place.end > start) {
          const part = piece.slice(
            Math.max(0, place.before.start - start),
            place.end - start,
          );
          parts.set(place, [...(parts.get(place) ?? []), part]);
        }
      }
      start = end;
      if (start >= last) {
        break;
      }
    }
    return [...parts].flatMap(([place, read]) => {
      const value = this.place.secretAt(place, {
        bytes: Buffer.concat(read),
        size,
      });
      return value === null ? [] : [{ secret: place.secret, value }];
    });
  }

  private async look(
    conversation: PlacedConversation,
    { seen, beside }: { seen: Seen; beside: boolean },
  ): Promise<void> {
    const secrets = await this.secrets.fleeting.current();
    if (secrets.longestForm === 0) {
      return;
    }
    const before = this.textOf(seen);
    await this.lookInMain(conversation, { seen, secrets });
    if (beside) {
      await this.lookBeside(conversation, { seen, secrets });
    }
    if (this.textOf(seen) !== before) {
      await this.repository.save(seen.places);
    }
  }

  private async lookInMain(
    { conversationId, file }: PlacedConversation,
    { seen, secrets }: { seen: Seen; secrets: SearchedSecrets },
  ): Promise<void> {
    const size = await this.files.size(file);
    if (size === null) {
      return;
    }
    const known = this.mains.get(conversationId);
    const goesOn =
      known?.secrets === secrets &&
      size >= known.end &&
      (await this.follows(file, known));
    const search = goesOn ? known : this.place.search(secrets);
    this.mains.set(conversationId, { value: search, size: 1 });
    while (search.end < size) {
      const piece = await this.files.read(file, {
        start: search.end,
        length: Math.min(PIECE_BYTES, size - search.end),
      });
      if (piece.length === 0) {
        break;
      }
      search.add(piece);
    }
    this.put(seen, { path: null, search });
  }

  private async follows(
    file: string,
    { end, lastRead }: PlaceSearch,
  ): Promise<boolean> {
    const bytes = await this.files.read(file, {
      start: end - lastRead.length,
      length: lastRead.length,
    });
    return Buffer.from(bytes).equals(lastRead);
  }

  private async lookBeside(
    { sessionId, conversationId }: PlacedConversation,
    { seen, secrets }: { seen: Seen; secrets: SearchedSecrets },
  ): Promise<void> {
    const kept = await this.sessions.kept.whole({ sessionId, conversationId });
    if (kept === null) {
      return;
    }
    for (const file of kept.files) {
      const known = seen.beside.get(file.path) ?? null;
      if (known?.hash === file.hash && known.secrets === secrets) {
        continue;
      }
      await (file.isDatabase
        ? this.lookInDatabase(sessionId, { seen, secrets, kept, file })
        : this.lookInSide(sessionId, { seen, secrets, kept, file }));
      seen.beside.set(file.path, { hash: file.hash, secrets });
    }
    const paths = new Set(kept.files.map(({ path }) => path));
    seen.places.onlyBeside(paths, this.clock.now());
  }

  private async lookInSide(
    sessionId: string,
    {
      seen,
      secrets,
      kept: { copy },
      file: { path },
    }: {
      seen: Seen;
      secrets: SearchedSecrets;
      kept: KeptWhole;
      file: KeptSideFile;
    },
  ): Promise<void> {
    const search = this.place.search(secrets);
    for await (const piece of this.sessions.kept.read(sessionId, {
      copy,
      path,
    })) {
      search.add(piece);
    }
    this.put(seen, { path, search });
  }

  private async lookInDatabase(
    sessionId: string,
    {
      seen,
      secrets,
      kept,
      file,
    }: {
      seen: Seen;
      secrets: SearchedSecrets;
      kept: KeptWhole;
      file: KeptSideFile;
    },
  ): Promise<void> {
    const secret = await this.databases.secretIn({
      sessionId,
      kept,
      file,
      mask: { reach: secrets.longestForm, bytes: secrets.bytes },
    });
    if (secret === "holds-secret") {
      seen.places.holdBack(file.path, this.clock.now());
    }
  }

  private put(
    { places, numbers }: Seen,
    { path, search }: { path: string | null; search: PlaceSearch },
  ): void {
    const numberOf = (secret: string): number => {
      const known = numbers.get(secret) ?? Math.max(0, ...numbers.values()) + 1;
      numbers.set(secret, known);
      return known;
    };
    places.put({ path, places: search.places(numberOf) }, this.clock.now());
  }

  private textOf({ places: { files, databases } }: Seen): string {
    return JSON.stringify({ files, databases });
  }
}
