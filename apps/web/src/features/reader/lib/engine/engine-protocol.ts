import type { QuoteAnchor } from "@repo/passage/quote-anchor";
import type { Placement } from "@repo/passage/resolve";

import type { FindTally } from "~/features/reader/lib/find/tally";
import type { ParsedDocument } from "~/features/reader/lib/markdown/block";

export type ParseRequest = {
  id: number;
  kind: "parse";
  fingerprint: string;
  text: string;
  folder: string;
};

export type SourceCode = { language: string; code: string };

export type TokensRequest = SourceCode & { id: number; kind: "tokens" };

export type FindRequest = {
  id: number;
  kind: "find";
  corpus: string;
  parts: readonly string[] | null;
  query: string;
};

export type FindSearch = {
  corpus: string;
  parts: () => readonly string[];
  query: string;
};

export type AnchorRequest = {
  id: number;
  kind: "anchor";
  corpus: string;
  units: readonly (readonly string[])[] | null;
  anchors: readonly QuoteAnchor[];
};

export type AnchorSearch = {
  corpus: string;
  units: () => readonly (readonly string[])[];
  anchors: readonly QuoteAnchor[];
};

export type EngineRequest =
  | ParseRequest
  | TokensRequest
  | FindRequest
  | AnchorRequest;

export type ParseInput = { fingerprint: string; text: string; folder: string };

export type DiffSide = "before" | "after";

export type TokenTarget =
  | { kind: "source" }
  | { kind: "block"; index: number }
  | { kind: "diff"; index: number; side: DiffSide };

export type ColouredPart = { fingerprint: string; target: TokenTarget };

export type ColouringKey = ColouredPart & { language: string };

export type ColouringInput = ColouringKey & { code: string };

export type Colouring = { key: string; language: string };

type FoundResponse = {
  id: number;
  kind: "found";
  rows: Uint32Array;
  counts: Uint32Array;
};

export type EngineResponse =
  | { id: number; kind: "parsed"; document: ParsedDocument }
  | { id: number; kind: "tokens"; tokens: Uint32Array }
  | FoundResponse
  | { id: number; kind: "anchored"; placed: readonly (Placement | null)[] }
  | { id: number; kind: "failed" };

export type EngineReply = {
  response: EngineResponse;
  transfer: Transferable[];
};

export type EngineTransport = {
  send: (request: EngineRequest) => void;
  onResponse: (listener: (response: EngineResponse) => void) => void;
  onFailure: (listener: () => void) => void;
  close: () => void;
};

export type EngineClient = {
  parse: (document: ParseInput) => Promise<ParsedDocument>;
  parsed: (
    document: Pick<ParseInput, "fingerprint" | "folder">,
  ) => ParsedDocument | null;
  onParsed: (listener: () => void) => () => void;
  tokens: (
    colouring: Colouring & { code: string },
  ) => Promise<Uint32Array | null>;
  knownTokens: (key: string) => Uint32Array | null;
  find: (search: FindSearch) => Promise<FindTally | null>;
  anchors: (
    search: AnchorSearch,
  ) => Promise<readonly (Placement | null)[] | null>;
  warm: () => void;
};
