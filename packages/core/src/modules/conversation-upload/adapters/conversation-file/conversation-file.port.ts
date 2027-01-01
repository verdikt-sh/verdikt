export const CONVERSATION_FILE_PORT = Symbol("CONVERSATION_FILE_PORT");

export interface FileSpan {
  start: number;
  length: number;
}

export interface ConversationFilePort {
  size(file: string): Promise<number | null>;
  remove(path: string): Promise<void>;
  read(file: string, span: FileSpan): Promise<Uint8Array>;
}
