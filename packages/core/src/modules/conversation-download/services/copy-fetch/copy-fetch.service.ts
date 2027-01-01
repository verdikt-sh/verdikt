import { Inject, Injectable } from "@nestjs/common";
import {
  DOWNLOADED_CONVERSATION_PORT,
  type DownloadedConversationPort,
  type DownloadOf,
} from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.port";
import type { ConversationDownload } from "@repo/core/modules/conversation-download/domain/conversation-download/conversation-download.types";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  isServerWide,
  ServerAppTooOldException,
  ServerSessionEndedException,
  ServerTooOldException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  type ServerConversationCopy,
  ServerService,
} from "@repo/core/modules/server/server.service";

const CHUNKS_AT_ONCE = 4;

const ASSEMBLY_TURNS = 2;

export interface CopyOnServer {
  orgId: string;
  copy: ServerConversationCopy;
}

export type Away =
  | "app-outdated"
  | "server-away"
  | "server-outdated"
  | "signed-out";

type Fetched = Away | "corrupted" | "fetched" | "not-kept" | "pruned";

@Injectable()
export class CopyFetchService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(DOWNLOADED_CONVERSATION_PORT)
    private readonly downloads: DownloadedConversationPort,
    private readonly server: ServerService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-download" });
  }

  public async fetchWhole(
    of: DownloadOf,
    { onServer, isClosed }: { onServer: CopyOnServer; isClosed: () => boolean },
  ): Promise<ConversationDownload> {
    for (let turn = 0; turn < ASSEMBLY_TURNS; turn += 1) {
      const fetched = await this.fetchMissing(of, { onServer, isClosed });
      if (fetched !== "fetched") {
        return fetched;
      }
      const assembled = await this.downloads.assemble(of, onServer.copy);
      if (assembled === "assembled") {
        return "downloaded";
      }
      if (assembled === "other-size") {
        break;
      }
    }
    return this.corrupted(of);
  }

  private async fetchMissing(
    of: DownloadOf,
    {
      onServer: { orgId, copy },
      isClosed,
    }: { onServer: CopyOnServer; isClosed: () => boolean },
  ): Promise<Fetched | "interrupted"> {
    const held = await this.downloads.heldChunks(of);
    const missing = Array.from({ length: copy.chunks }, (_, seq) => seq).filter(
      (seq) => !held.has(seq),
    );
    for (let from = 0; from < missing.length; from += CHUNKS_AT_ONCE) {
      if (isClosed()) {
        return "interrupted";
      }
      const fetched = await Promise.all(
        missing
          .slice(from, from + CHUNKS_AT_ONCE)
          .map((seq) => this.fetch(of, { orgId, seq })),
      );
      const failed = fetched.find((each) => each !== "fetched") ?? null;
      if (failed !== null) {
        return failed;
      }
    }
    return "fetched";
  }

  private async fetch(
    of: DownloadOf,
    { orgId, seq }: { orgId: string; seq: number },
  ): Promise<Fetched> {
    try {
      const chunk = await this.server.readConversationChunk({
        orgId,
        copyId: of.copyId,
        seq,
      });
      if (typeof chunk === "string") {
        return chunk === "copy-gone" ? "not-kept" : "pruned";
      }
      return (await this.downloads.addChunk(of, { seq, ...chunk }))
        ? "fetched"
        : this.corrupted(of);
    } catch (error) {
      if (!isServerWide(error)) {
        throw error;
      }
      return this.away(error);
    }
  }

  public away(error: unknown): Away {
    this.logger.info("a conversation download waits for the server", {
      err: error,
    });
    if (error instanceof ServerSessionEndedException) {
      return "signed-out";
    }
    if (error instanceof ServerAppTooOldException) {
      return "app-outdated";
    }
    return error instanceof ServerTooOldException
      ? "server-outdated"
      : "server-away";
  }

  private corrupted(of: DownloadOf): "corrupted" {
    this.logger.warn("a downloaded conversation is not what the server lists", {
      ...of,
    });
    return "corrupted";
  }
}
