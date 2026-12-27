export const DOWNLOADED_CONVERSATION_PORT = Symbol(
  "DOWNLOADED_CONVERSATION_PORT",
);

export interface DownloadOf {
  sessionId: string;
  copyId: string;
}

export interface DownloadedConversation {
  copyId: string;
  bytes: number;
  file: string;
}

export interface DownloadedChunk {
  seq: number;
  hash: string;
  gzip: Uint8Array;
}

export interface WholeCopy {
  chunks: number;
  bytes: number;
}

export interface DownloadsPrune {
  at: Date;
  busy: ReadonlySet<string>;
}

export type Assembled = "assembled" | "chunk-missing" | "other-size";

export interface DownloadedConversationPort {
  find(sessionId: string): Promise<DownloadedConversation | null>;
  among(sessionIds: readonly string[]): Promise<ReadonlySet<string>>;
  heldChunks(of: DownloadOf): Promise<ReadonlySet<number>>;
  addChunk(of: DownloadOf, chunk: DownloadedChunk): Promise<boolean>;
  assemble(of: DownloadOf, whole: WholeCopy): Promise<Assembled>;
  discardChunks(of: DownloadOf): Promise<void>;
  remove(sessionId: string): Promise<void>;
  used(sessionId: string, at: Date): Promise<void>;
  prune(prune: DownloadsPrune): Promise<void>;
}
