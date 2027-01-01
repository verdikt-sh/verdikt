import { createHash } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import {
  SIDE_UPLOAD_REPOSITORY,
  type SideUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/side-upload/side-upload.repository.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { ConversationChunkDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-chunk/conversation-chunk.domain-service";
import { SentBytesDomainService } from "@repo/core/modules/conversation-upload/domain/services/sent-bytes/sent-bytes.domain-service";
import type {
  ConversationReadBack,
  FileReadBack,
  MissingOnServer,
} from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.types";
import { MaskedPlacesService } from "@repo/core/modules/conversation-upload/services/masked-places/masked-places.service";
import {
  type ByteMask,
  FlowSecretService,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { ServerSideFile } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  isServerWide,
  ServerTooOldException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import type { KeptWhole } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CONVERSATION_CHUNK_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";

interface OnServer {
  id: string;
  chunks: number;
  hash: string | null;
}

interface Compared {
  file: Omit<FileReadBack, "hash" | "sentHash">;
  isCurrent: boolean;
  onServer: OnServer;
}

type Comparison =
  | "hidden"
  | { isMasked: boolean; hash: string; sentHash: string }
  | "differs"
  | "pruned";

@Injectable()
export class ReadBackService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(SIDE_UPLOAD_REPOSITORY)
    private readonly sides: SideUploadRepositoryPort,
    private readonly chunks: ConversationChunkDomainService,
    private readonly sentBytes: SentBytesDomainService,
    private readonly server: ServerService,
    private readonly sessions: SessionService,
    private readonly secrets: FlowSecretService,
    private readonly places: MaskedPlacesService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-read-back" });
  }

  public async of(
    upload: ConversationUploadAggregate,
  ): Promise<ConversationReadBack> {
    try {
      return await this.sessions.kept.hold(upload.sessionId, () =>
        this.compare(upload),
      );
    } catch (error) {
      if (!isServerWide(error)) {
        throw error;
      }
      this.logger.info("a conversation read back waits for the server", {
        conversationId: upload.conversationId,
        err: error,
      });
      return { kind: "unreachable" };
    }
  }

  private ended({
    state,
    refusal,
  }: ConversationUploadAggregate): ConversationReadBack {
    if (refusal === "secrets-lost") {
      return this.missing(null, refusal);
    }
    if (state === "missing") {
      return this.missing(null, "not-kept-here");
    }
    return state === "too-large"
      ? { kind: "too-large", path: null }
      : this.missing(null, "refused");
  }

  private async compare(
    upload: ConversationUploadAggregate,
  ): Promise<ConversationReadBack> {
    if (!upload.isFollowing && !upload.takesSides) {
      return this.ended(upload);
    }
    const kept = await this.sessions.kept.refreshed(upload, {
      onlyAdds: true,
    });
    if (kept === "absent") {
      return this.missing(null, "not-kept-here");
    }
    if (kept === "replaced") {
      return this.missing(null, "not-sent-yet");
    }
    if (kept === "too-large") {
      return { kind: "too-large", path: null };
    }
    const behind = kept.leftBehind.at(0) ?? null;
    if (behind !== null) {
      return behind.why === "too-large"
        ? { kind: "too-large", path: behind.path }
        : this.missing(behind.path, behind.why);
    }
    const main = await this.mainOf(upload, kept);
    if ("kind" in main) {
      return main;
    }
    const compared = await this.comparedOf(upload, { kept, main });
    if ("kind" in compared) {
      return compared;
    }
    const mask = await this.maskOf(upload);
    if (typeof mask === "string") {
      return this.missing(null, mask);
    }
    let isMasked = false;
    const files: FileReadBack[] = [];
    for (const each of compared) {
      const comparison = await this.compared(upload, { kept, each, mask });
      if (typeof comparison === "string") {
        return this.unequal(comparison, each);
      }
      const { hash, sentHash } = comparison;
      isMasked ||= comparison.isMasked;
      files.push({ ...each.file, hash, sentHash });
    }
    const now = await this.sessions.kept.refreshed(upload, {
      onlyAdds: true,
    });
    if (typeof now === "string" || now.copy !== kept.copy) {
      return this.missing(null, "not-sent-yet");
    }
    return {
      kind: "equal",
      copyId: upload.copyId,
      bytes: kept.files.reduce((total, { bytes }) => total + bytes, kept.bytes),
      files,
      isMasked,
    };
  }

  private unequal(
    comparison: "differs" | "hidden" | "pruned",
    { file: { path }, isCurrent }: Compared,
  ): ConversationReadBack {
    if (comparison === "hidden") {
      return this.missing(path, "secrets-hidden");
    }
    if (!isCurrent) {
      return this.missing(path, "not-sent-yet");
    }
    return comparison === "pruned"
      ? this.missing(path, comparison)
      : { kind: "differs", path };
  }

  private async maskOf(
    upload: ConversationUploadAggregate,
  ): Promise<ByteMask | "secrets-lost" | "secrets-unreadable"> {
    return (await this.places.recall(upload, { beside: true })) === "lost"
      ? "secrets-lost"
      : ((await this.secrets.byteMask()) ?? "secrets-unreadable");
  }

  private missing(
    path: string | null,
    why: MissingOnServer,
  ): ConversationReadBack {
    return { kind: "missing", path, why };
  }

  private async mainOf(
    { orgId, copyId, sessionId }: ConversationUploadAggregate,
    kept: KeptWhole,
  ): Promise<OnServer | ConversationReadBack> {
    const copies = await this.server.conversationCopies({
      orgId,
      sessionIds: [sessionId],
    });
    if (copies === "not-offered") {
      return this.missing(null, "server-outdated");
    }
    const copy = copies.find(({ id }) => id === copyId) ?? null;
    if (copy === null || copy.bytes < kept.bytes) {
      return this.missing(null, "not-sent-yet");
    }
    if (!copy.complete) {
      return this.missing(null, "pruned");
    }
    return copy.bytes > kept.bytes
      ? { kind: "differs", path: null }
      : { id: copyId, chunks: copy.chunks, hash: null };
  }

  private async comparedOf(
    upload: ConversationUploadAggregate,
    { kept, main }: { kept: KeptWhole; main: OnServer },
  ): Promise<Compared[] | ConversationReadBack> {
    const compared: Compared[] = [
      {
        file: {
          path: null,
          bytes: kept.bytes,
          isDatabase: false,
          source: kept.source,
        },
        isCurrent: true,
        onServer: main,
      },
    ];
    if (kept.files.length === 0) {
      return compared;
    }
    const listed = await this.listed(upload);
    if (listed === null) {
      return this.missing(kept.files[0]?.path ?? null, "server-outdated");
    }
    const states = new Map(
      (await this.sides.findOfUpload(upload.id)).map((side) => [
        side.path,
        side,
      ]),
    );
    for (const { path, bytes, hash, isDatabase, source } of kept.files) {
      const known = states.get(path) ?? null;
      const isCurrent = known?.isOf({ copyId: upload.copyId, hash }) === true;
      if (isCurrent && known.heldBack !== null) {
        return known.heldBack === "too-large"
          ? { kind: "too-large", path }
          : this.missing(path, known.heldBack);
      }
      const onServer = listed.get(path) ?? null;
      if (onServer === null || (!isCurrent && onServer.bytes !== bytes)) {
        return this.missing(path, "not-sent-yet");
      }
      if (!onServer.complete) {
        return this.missing(path, "pruned");
      }
      compared.push({
        file: { path, bytes, isDatabase, source },
        isCurrent,
        onServer,
      });
    }
    return compared;
  }

  private async listed({
    orgId,
    copyId,
  }: ConversationUploadAggregate): Promise<ReadonlyMap<
    string,
    ServerSideFile
  > | null> {
    try {
      const files = await this.server.offered.sideFiles({ orgId, copyId });
      return new Map(
        files === "copy-gone" ? [] : files.map((file) => [file.path, file]),
      );
    } catch (error) {
      if (error instanceof ServerTooOldException) {
        return null;
      }
      throw error;
    }
  }

  private async compared(
    { orgId, sessionId }: ConversationUploadAggregate,
    { kept, each, mask }: { kept: KeptWhole; each: Compared; mask: ByteMask },
  ): Promise<Comparison> {
    const { file, onServer } = each;
    const local = this.sentBytes.against(
      this.sessions.kept.read(sessionId, { copy: kept.copy, path: file.path }),
      { mask: file.isDatabase ? null : mask },
    );
    const digest = createHash("sha256");
    let isSame = true;
    try {
      for (let seq = 0; seq < onServer.chunks; seq += 1) {
        const chunk = await this.server.readConversationChunk({
          orgId,
          copyId: onServer.id,
          seq,
        });
        if (typeof chunk === "string") {
          return "pruned";
        }
        const raw = await this.chunks.unpack(chunk, {
          largestBytes: CONVERSATION_CHUNK_LARGEST_BYTES,
        });
        if (raw === null) {
          return "differs";
        }
        isSame = (await local.matches(raw)) && isSame;
        if (local.isHiddenThere) {
          return "hidden";
        }
        digest.update(raw);
      }
      if (!isSame) {
        return "differs";
      }
      const sentHash = digest.digest("hex");
      if (
        !(await local.isOver()) ||
        (onServer.hash !== null && sentHash !== onServer.hash)
      ) {
        return "differs";
      }
      return { isMasked: local.isMasked, hash: local.hash, sentHash };
    } finally {
      await local.close();
    }
  }
}
