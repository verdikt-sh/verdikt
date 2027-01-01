import { Inject, Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import {
  DOWNLOADED_CONVERSATION_PORT,
  type DownloadedChunk,
  type DownloadedConversationPort,
  type DownloadOf,
} from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { ServerSideFile } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  isServerWide,
  ServerTooOldException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import type { BesideFile } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";

const FILES_AT_ONCE = 4;

interface OnServer {
  orgId: string;
  of: DownloadOf;
}

class SideFileGoneError extends Error {}

export interface BesideDownload {
  files: BesideFile[];
  damaged: string[];
}

@Injectable()
export class BesideDownloadService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(DOWNLOADED_CONVERSATION_PORT)
    private readonly downloads: DownloadedConversationPort,
    private readonly server: ServerService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-download" });
  }

  public async fetch(onServer: OnServer): Promise<BesideFile[] | null> {
    try {
      return (await this.fetchOf(onServer, await this.listed(onServer))).files;
    } catch (error) {
      if (!isServerWide(error)) {
        throw error;
      }
      this.logger.info("the files beside a conversation wait for the server", {
        ...onServer.of,
        err: error,
      });
      return null;
    }
  }

  public async fetchProven(
    onServer: OnServer,
    paths: ReadonlySet<string>,
  ): Promise<BesideDownload> {
    if (paths.size === 0) {
      return { files: [], damaged: [] };
    }
    const files = await this.server.offered.sideFiles({
      orgId: onServer.orgId,
      copyId: onServer.of.copyId,
    });
    return this.fetchOf(
      onServer,
      files === "copy-gone" ? [] : files.filter(({ path }) => paths.has(path)),
    );
  }

  private async fetchOf(
    onServer: OnServer,
    listed: readonly ServerSideFile[],
  ): Promise<BesideDownload> {
    const fetched = await inBatches(listed, {
      size: FILES_AT_ONCE,
      map: async (file) => ({
        path: file.path,
        got: await this.file(onServer, file),
      }),
    });
    return {
      files: fetched.flatMap(({ path, got }) =>
        "file" in got ? [{ path, file: got.file }] : [],
      ),
      damaged: fetched.flatMap(({ path, got }) =>
        "why" in got && got.why === "damaged" ? [path] : [],
      ),
    };
  }

  private async listed({
    orgId,
    of: { copyId },
  }: OnServer): Promise<readonly ServerSideFile[]> {
    try {
      const files = await this.server.offered.sideFiles({ orgId, copyId });
      return files === "copy-gone" ? [] : files;
    } catch (error) {
      if (error instanceof ServerTooOldException) {
        return [];
      }
      throw error;
    }
  }

  private async file(
    onServer: OnServer,
    { id, path, hash, bytes, chunks, complete }: ServerSideFile,
  ): Promise<{ file: string } | { why: "damaged" | "gone" }> {
    let why: "damaged" | "gone" = "gone";
    try {
      const file = complete
        ? await this.downloads.addBeside(onServer.of, {
            hash,
            bytes,
            chunks: this.chunksOf(onServer.orgId, { id, chunks }),
          })
        : null;
      if (file !== null) {
        return { file };
      }
      why = complete ? "damaged" : "gone";
    } catch (error) {
      if (!(error instanceof SideFileGoneError)) {
        throw error;
      }
    }
    this.logger.warn(
      "a file beside a conversation did not come back from the server",
      { ...onServer.of, path, why },
    );
    return { why };
  }

  private async *chunksOf(
    orgId: string,
    { id: copyId, chunks }: { id: string; chunks: number },
  ): AsyncGenerator<DownloadedChunk> {
    for (let seq = 0; seq < chunks; seq += 1) {
      const chunk = await this.server.readConversationChunk({
        orgId,
        copyId,
        seq,
      });
      if (typeof chunk === "string") {
        throw new SideFileGoneError();
      }
      yield { seq, ...chunk };
    }
  }
}
