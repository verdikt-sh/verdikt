import { createHash } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import {
  SIDE_UPLOAD_REPOSITORY,
  type SideUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/side-upload/side-upload.repository.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import type {
  ConversationUploadOwner,
  SentConversationChunk,
} from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import { MaskedPiecesDomainService } from "@repo/core/modules/conversation-upload/domain/services/masked-pieces/masked-pieces.domain-service";
import {
  MOST_PAST_CONVERSATIONS,
  type PastPace,
  PastPaceDomainService,
  type PastTurn,
} from "@repo/core/modules/conversation-upload/domain/services/past-pace/past-pace.domain-service";
import { SideUploadAggregate } from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.aggregate";
import type { SideFileHeldBack } from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.types";
import { ChunkDeliveryService } from "@repo/core/modules/conversation-upload/services/chunk-delivery/chunk-delivery.service";
import { ConversationBeginningService } from "@repo/core/modules/conversation-upload/services/conversation-beginning/conversation-beginning.service";
import { MaskedPlacesService } from "@repo/core/modules/conversation-upload/services/masked-places/masked-places.service";
import { ServerRoomService } from "@repo/core/modules/conversation-upload/services/server-room/server-room.service";
import { SidePastService } from "@repo/core/modules/conversation-upload/services/side-past/side-past.service";
import { SideSecretService } from "@repo/core/modules/conversation-upload/services/side-secret/side-secret.service";
import {
  type ByteMask,
  FlowSecretService,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import type {
  KeptSideFile,
  KeptWhole,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CONVERSATION_CHUNK_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";
import { CONVERSATION_SIDE_FILES_FEATURE } from "@repo/server-contract/protocol";

const MOST_REFUSALS = 3;

type KnownSides = ReadonlyMap<string, SideUploadAggregate>;

type Outcome = "done" | "failed" | "later" | "server-stops";

type FileOutcome = Outcome | "refused" | "unshared";

type Sent = SentConversationChunk | "later" | "server-stops" | "unshared";

interface SideOf {
  upload: ConversationUploadAggregate;
  kept: KeptWhole;
  file: KeptSideFile;
  mask: ByteMask;
}

@Injectable()
export class SideUploadService {
  private readonly logger: LoggerPort;
  private readonly waiting = new Set<string>();
  private isResumed = false;

  public constructor(
    @Inject(CONVERSATION_UPLOAD_REPOSITORY)
    private readonly uploads: ConversationUploadRepositoryPort,
    @Inject(SIDE_UPLOAD_REPOSITORY)
    private readonly sides: SideUploadRepositoryPort,
    private readonly delivery: ChunkDeliveryService,
    private readonly pieces: MaskedPiecesDomainService,
    private readonly past: SidePastService,
    private readonly databases: SideSecretService,
    private readonly places: MaskedPlacesService,
    private readonly beginnings: ConversationBeginningService,
    private readonly server: ServerService,
    private readonly room: ServerRoomService,
    private readonly paces: PastPaceDomainService,
    private readonly sessions: SessionService,
    private readonly secrets: FlowSecretService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-side-upload" });
  }

  public caughtUp({ id }: ConversationUploadAggregate): "go-on" {
    this.waiting.add(id);
    return "go-on";
  }

  public restarted({ id }: ConversationUploadAggregate): void {
    this.waiting.delete(id);
  }

  public async drain(
    orgIds: readonly string[],
    turn: PastTurn,
  ): Promise<"done" | "more"> {
    await this.resume();
    await this.sendWaiting(this.paces.ofToday(turn));
    let isLeft = false;
    for (const orgId of orgIds) {
      const membership = await this.server.membership(orgId);
      const past =
        membership === null
          ? "done"
          : await this.sendPast({ orgId, owner: membership.memberId }, turn);
      isLeft ||= past === "more";
    }
    return isLeft ? "more" : "done";
  }

  private async sendPast(
    owner: ConversationUploadOwner,
    turn: PastTurn,
  ): Promise<"done" | "more"> {
    if (!(await this.maySend(owner))) {
      return "done";
    }
    const pace = this.paces.ofPast(turn);
    for (let tried = 0; tried < MOST_PAST_CONVERSATIONS; tried += 1) {
      const id = await this.past.next(owner);
      if (id === null) {
        return "done";
      }
      if (pace.stops()) {
        break;
      }
      const upload = await this.uploads.getById(id);
      const outcome =
        upload?.takesSides === true ? await this.attempt(upload, pace) : "done";
      if (outcome === "server-stops") {
        return "done";
      }
      if (outcome === "later") {
        break;
      }
      if (outcome === "failed") {
        this.past.failed(owner);
      } else {
        this.past.settled(owner);
      }
    }
    return "more";
  }

  private async sendWaiting(pace: PastPace): Promise<void> {
    const stopped = new Set<string>();
    for (const id of this.waiting) {
      if (pace.isCut()) {
        return;
      }
      const upload = await this.uploads.getById(id);
      if (upload?.takesSides !== true) {
        this.waiting.delete(id);
        continue;
      }
      const { orgId } = upload;
      if (stopped.has(orgId) || !(await this.maySend(upload))) {
        continue;
      }
      const outcome = await this.attempt(upload, pace);
      if (outcome === "done" || outcome === "failed") {
        this.waiting.delete(id);
      }
      if (outcome === "server-stops") {
        stopped.add(orgId);
      }
    }
  }

  private async resume(): Promise<void> {
    if (this.isResumed) {
      return;
    }
    for (const side of await this.sides.findAll()) {
      if (side.isWaiting) {
        this.waiting.add(side.uploadId);
      }
    }
    this.isResumed = true;
  }

  private async maySend({
    orgId,
    owner,
  }: ConversationUploadOwner): Promise<boolean> {
    return (
      this.server.offers(orgId, CONVERSATION_SIDE_FILES_FEATURE) &&
      (await this.server.connection(orgId))?.link === "reachable" &&
      (await this.server.membership(orgId))?.memberId === owner &&
      (await this.room.takes(orgId, "side"))
    );
  }

  private async attempt(
    upload: ConversationUploadAggregate,
    pace: PastPace,
  ): Promise<Outcome> {
    try {
      return await this.sessions.kept.hold(upload.sessionId, () =>
        this.send(upload, pace),
      );
    } catch (error) {
      this.logger.warn("the files beside a conversation could not be sent", {
        conversationId: upload.conversationId,
        err: error,
      });
      return "failed";
    }
  }

  private async send(
    upload: ConversationUploadAggregate,
    pace: PastPace,
  ): Promise<Outcome> {
    const kept =
      (await this.sessions.kept.whole(upload)) ??
      (await this.sessions.kept.refreshed(upload));
    if (typeof kept === "string") {
      return "done";
    }
    const known = new Map(
      (await this.sides.findOfUpload(upload.id)).map((side) => [
        side.path,
        side,
      ]),
    );
    await this.tellLeftBehind(upload, { kept, known });
    const recalled = await this.places.recall(upload, { beside: true });
    let refusals = 0;
    for (const file of kept.files) {
      const side = known.get(file.path) ?? null;
      const isCurrent =
        side?.isOf({ copyId: upload.copyId, hash: file.hash }) === true;
      if (isCurrent && !side.isTriedAgain) {
        continue;
      }
      if (pace.stops()) {
        return "later";
      }
      const mask = await this.secrets.byteMask();
      if (mask === null) {
        return "server-stops";
      }
      if (
        recalled === "lost" ||
        (await this.wasBeforeSecretsWereLost(upload, mask))
      ) {
        await this.holdBack(upload, { file, why: "secrets-lost" });
        continue;
      }
      const outcome = await this.sendFile(
        { upload, kept, file, mask },
        { side: isCurrent ? side : null, pace },
      );
      if (outcome === "refused") {
        refusals += 1;
      } else if (outcome !== "done") {
        return outcome === "unshared" ? "done" : outcome;
      }
      if (refusals === MOST_REFUSALS) {
        return "failed";
      }
    }
    return "done";
  }

  private async tellLeftBehind(
    upload: ConversationUploadAggregate,
    { kept, known }: { kept: KeptWhole; known: KnownSides },
  ): Promise<void> {
    const held = new Set(kept.files.map(({ path }) => path));
    for (const { path, why } of kept.leftBehind) {
      if (!held.has(path) && known.get(path)?.state !== why) {
        await this.holdBack(upload, {
          file: { path, hash: "", bytes: 0 },
          why,
        });
      }
    }
  }

  private async wasBeforeSecretsWereLost(
    upload: ConversationUploadAggregate,
    { since }: ByteMask,
  ): Promise<boolean> {
    return (
      since !== null &&
      (await this.beginnings.comparedTo(since, upload)) !== "after"
    );
  }

  private async sendFile(
    of: SideOf,
    { side, pace }: { side: SideUploadAggregate | null; pace: PastPace },
  ): Promise<FileOutcome> {
    const { upload, file } = of;
    const secret = file.isDatabase ? await this.secretIn(of) : null;
    if (secret !== null) {
      await this.holdBack(upload, { file, why: secret });
      return "done";
    }
    const resumed = side?.state === "sending" ? side : null;
    const first = await this.sendFrom(of, {
      side: resumed ?? this.begun(upload, file),
      pace,
    });
    const sent =
      first === "conflict"
        ? await this.sendFrom(of, { side: this.begun(upload, file), pace })
        : first;
    return this.settled(sent, { upload, file });
  }

  private async secretIn({
    upload: { conversationId, sessionId },
    kept,
    file,
    mask,
  }: SideOf): Promise<"holds-secret" | "unsure" | null> {
    return (await this.places.isHeldBack(conversationId, file.path))
      ? "holds-secret"
      : this.databases.secretIn({ sessionId, kept, file, mask });
  }

  private async settled(
    sent: Sent,
    { upload, file }: Pick<SideOf, "file" | "upload">,
  ): Promise<FileOutcome> {
    if (sent === "stored") {
      return "done";
    }
    if (sent === "later" || sent === "server-stops" || sent === "unshared") {
      return sent;
    }
    if (sent === "store-full") {
      this.room.ranOut(upload.orgId, "side");
      return "server-stops";
    }
    await this.holdBack(upload, {
      file,
      why: sent === "too-large" ? sent : "refused",
    });
    return sent === "too-large" ? "done" : "refused";
  }

  private async sendFrom(
    { upload, kept, file, mask }: SideOf,
    { side, pace }: { side: SideUploadAggregate; pace: PastPace },
  ): Promise<Sent> {
    const digest = createHash("sha256");
    const source = this.sessions.kept.read(upload.sessionId, {
      copy: kept.copy,
      path: file.path,
    });
    let seq = 0;
    let start = 0;
    for await (const raw of this.pieces.of(source, {
      mask,
      largestBytes: CONVERSATION_CHUNK_LARGEST_BYTES,
    })) {
      digest.update(raw);
      const sentHash = digest.copy().digest("hex");
      const end = start + raw.length;
      if (seq < side.nextSeq) {
        if (seq === side.nextSeq - 1 && sentHash !== side.sentHash) {
          return "conflict";
        }
      } else {
        if (pace.isCut()) {
          return "later";
        }
        if (!(await this.room.takes(upload.orgId, "side"))) {
          return "server-stops";
        }
        const answer = await this.delivery.deliverSide(upload, {
          side,
          start,
          raw,
          wholeHash: end === file.bytes ? sentHash : null,
        });
        pace.asked();
        if (answer !== "stored") {
          return answer;
        }
        side.stored(sentHash, this.clock.now());
        if (end === file.bytes) {
          side.sent(this.clock.now());
        }
        await this.sides.save(side);
      }
      seq += 1;
      start = end;
    }
    if (side.state !== "sent") {
      throw new Error(`the copy of ${file.path} is not as long as it says`);
    }
    return "stored";
  }

  private begun(
    { id: uploadId, copyId }: ConversationUploadAggregate,
    { path, hash, bytes }: Pick<KeptSideFile, "bytes" | "hash" | "path">,
  ): SideUploadAggregate {
    const at = this.clock.now();
    return SideUploadAggregate.begin({
      id: uuidV7(at),
      at,
      uploadId,
      copyId,
      path,
      hash,
      bytes,
    });
  }

  private async holdBack(
    upload: ConversationUploadAggregate,
    {
      file,
      why,
    }: {
      file: Pick<KeptSideFile, "bytes" | "hash" | "path">;
      why: SideFileHeldBack;
    },
  ): Promise<void> {
    this.logger.warn("a file beside a conversation stays on this device", {
      conversationId: upload.conversationId,
      path: file.path,
      why,
    });
    const side = this.begun(upload, file);
    side.holdBack(why, this.clock.now());
    await this.sides.save(side);
  }
}
