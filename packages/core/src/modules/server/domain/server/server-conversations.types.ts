import type {
  ConversationChunkContent,
  ConversationCopiesPage,
  PutConversationChunkRefusal,
  ReadConversationChunkRefusal,
  ServerSideFilesPage,
} from "@repo/core/modules/server/domain/server/server-answer.types";
import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";

export type SideFileChunkUpload = {
  copyId: string;
  fileId: string;
  path: string;
  seq: number;
  start: number;
  hash: string;
  wholeHash: string | null;
  gzip: Uint8Array;
};

export type SideFilesWindow = {
  copyId: string;
  cursor: string | null;
};

export type ConversationCopiesWindow = {
  sessionIds: readonly string[];
  cursor: string | null;
};

export type MovedCopies = {
  copyIds: readonly string[];
  isMoved: boolean;
};

export interface ServerConversationCopiesPort {
  list(
    session: SessionKey,
    window: ConversationCopiesWindow,
  ): Promise<ServerAnswer<ConversationCopiesPage>>;
  readChunk(
    session: SessionKey,
    chunk: { copyId: string; seq: number },
  ): Promise<
    ServerAnswer<ConversationChunkContent, ReadConversationChunkRefusal>
  >;
  appendSide(
    session: SessionKey,
    chunk: SideFileChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>>;
  listSides(
    session: SessionKey,
    window: SideFilesWindow,
  ): Promise<ServerAnswer<ServerSideFilesPage, "copy-gone">>;
  markMoved(
    session: SessionKey,
    marked: MovedCopies,
  ): Promise<ServerAnswer<string[]>>;
}
