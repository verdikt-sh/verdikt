import type { SetAsideOutcome } from "@repo/core/libs/fs/leave-once-confirmed";
import type { AgentSidePlace } from "@repo/core/modules/agent-provider/agent-provider.service";

export const CONVERSATION_STORE_PORT = Symbol("CONVERSATION_STORE_PORT");

export interface ConversationPlace {
  conversationId: string;
  file: string;
}

export interface LocatedConversation extends ConversationPlace {
  beside: readonly AgentSidePlace[];
}

export interface CarriedFolder {
  from: string;
  to: string;
}

export interface ConversationCopy {
  place: LocatedConversation;
  at: Date;
}

export interface KeepOptions {
  onlyAdds?: boolean;
}

export type KeptConversation =
  | "kept"
  | "unchanged"
  | "absent"
  | "too-large"
  | "replaced";

export type PutBackConversation = "present" | "put-back" | "no-copy";

export interface ConversationEndRead {
  place: ConversationPlace;
  maxBytes: number;
}

export interface ConversationEnd {
  lines: readonly string[];
  whole: boolean;
}

export interface ConversationDestination extends ConversationPlace {
  folders: readonly CarriedFolder[];
}

export interface FileSource {
  size: number;
  mtimeMs: number;
}

export interface KeptSideFile {
  path: string;
  bytes: number;
  hash: string;
  isDatabase: boolean;
  source: FileSource;
}

export interface ProvenFile {
  path: string | null;
  bytes: number;
  hash: string;
  sentHash: string;
  isDatabase: boolean;
  source: FileSource;
}

export type LeftBehind = "too-large" | "unreadable";

export interface KeptWhole {
  copy: string;
  bytes: number;
  source: FileSource;
  files: readonly KeptSideFile[];
  leftBehind: readonly { path: string; why: LeftBehind }[];
}

export interface KeptRead {
  copy: string;
  path: string | null;
}

export interface BesideFile {
  path: string;
  file: string;
}

export interface BroughtConversation {
  file: string;
  beside: readonly BesideFile[];
}

export interface StoredConversationCopy {
  sessionId: string;
  bytes: number;
  copiedAt: Date;
}

export interface LeavingConversation {
  leavingId: string;
  copy: string;
  place: LocatedConversation | null;
}

export interface ProvenConversation {
  place: LocatedConversation;
  files: readonly ProvenFile[];
}

export type HeldOfProven = "all" | "other" | "nothing";

export type ProvenPutBack =
  | { kind: "put-back"; lost: string[] }
  | { kind: "damaged" }
  | { kind: "incomplete" };

export interface ConversationLeavingPort {
  setAside(
    sessionId: string,
    leaving: LeavingConversation,
  ): Promise<SetAsideOutcome>;
  putBack(leavingId: string): Promise<void>;
  drop(leavingId: string): Promise<void>;
  holds(proven: ProvenConversation): Promise<HeldOfProven>;
  putProvenBack(
    brought: BroughtConversation,
    proven: ProvenConversation,
  ): Promise<ProvenPutBack>;
}

export interface ConversationStorePort {
  readonly leaving: ConversationLeavingPort;
  copies(): Promise<StoredConversationCopy[]>;
  drop(sessionIds: readonly string[]): Promise<string[]>;
  keep(
    sessionId: string,
    copy: ConversationCopy & KeepOptions,
  ): Promise<KeptConversation>;
  putBack(
    sessionId: string,
    place: LocatedConversation,
  ): Promise<PutBackConversation>;
  unpack(sessionId: string, to: ConversationPlace): Promise<boolean>;
  carry(from: ConversationPlace, to: ConversationDestination): Promise<void>;
  putBackFrom(
    from: BroughtConversation,
    place: LocatedConversation,
  ): Promise<"put-back" | "incomplete">;
  isWhole(sessionId: string, place: LocatedConversation): Promise<boolean>;
  keptWhole(
    sessionId: string,
    conversationId: string,
  ): Promise<KeptWhole | null>;
  readKept(sessionId: string, read: KeptRead): AsyncIterable<Uint8Array>;
  valuesOf(sessionId: string, read: KeptRead): AsyncIterable<Uint8Array | null>;
  hold<Result>(sessionId: string, work: () => Promise<Result>): Promise<Result>;
  held(
    places: ReadonlyMap<string, ConversationPlace>,
  ): Promise<ReadonlySet<string>>;
  lastLines(
    sessionId: string,
    read: ConversationEndRead,
  ): Promise<ConversationEnd | null>;
  realPath(path: string): Promise<string | null>;
}
