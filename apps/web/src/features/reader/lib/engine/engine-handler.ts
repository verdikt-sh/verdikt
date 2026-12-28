import { resolveAnchors } from "@repo/passage/resolve";

import type {
  AnchorRequest,
  EngineReply,
  EngineRequest,
  FindRequest,
  ParseRequest,
  TokensRequest,
} from "~/features/reader/lib/engine/engine-protocol";
import {
  countMatches,
  foldQuery,
  foldText,
} from "~/features/reader/lib/find/match";
import { tokenize } from "~/features/reader/lib/highlight/highlighter";
import { parseDocument } from "~/features/reader/lib/markdown/parse-document";

const KEPT_CORPORA = 4;

function failed(id: number): EngineReply {
  return { response: { id, kind: "failed" }, transfer: [] };
}

function parse(request: ParseRequest): EngineReply {
  try {
    return {
      response: {
        id: request.id,
        kind: "parsed",
        document: parseDocument(request.text, request.folder),
      },
      transfer: [],
    };
  } catch {
    return failed(request.id);
  }
}

async function colour(request: TokensRequest): Promise<EngineReply> {
  const tokens = await tokenize(request);
  if (tokens === null) return failed(request.id);
  return {
    response: { id: request.id, kind: "tokens", tokens },
    transfer: [tokens.buffer],
  };
}

function keep<Corpus>(
  corpora: Map<string, Corpus>,
  { name, corpus }: { name: string; corpus: Corpus },
): void {
  corpora.delete(name);
  corpora.set(name, corpus);
  for (const oldest of corpora.keys()) {
    if (corpora.size <= KEPT_CORPORA) break;
    corpora.delete(oldest);
  }
}

function find(
  request: FindRequest,
  corpora: Map<string, readonly string[]>,
): EngineReply {
  if (request.parts !== null) {
    keep(corpora, {
      name: request.corpus,
      corpus: request.parts.map(foldText),
    });
  }
  const folded = corpora.get(request.corpus);
  if (folded === undefined) return failed(request.id);
  const query = foldQuery(request.query);
  const rows: number[] = [];
  const counts: number[] = [];
  for (const [row, part] of folded.entries()) {
    const count = countMatches(part, query);
    if (count === 0) continue;
    rows.push(row);
    counts.push(count);
  }
  const found = {
    rows: Uint32Array.from(rows),
    counts: Uint32Array.from(counts),
  };
  return {
    response: { id: request.id, kind: "found", ...found },
    transfer: [found.rows.buffer, found.counts.buffer],
  };
}

function anchor(
  request: AnchorRequest,
  corpora: Map<string, readonly (readonly string[])[]>,
): EngineReply {
  if (request.units !== null) {
    keep(corpora, { name: request.corpus, corpus: request.units });
  }
  const units = corpora.get(request.corpus);
  if (units === undefined) return failed(request.id);
  return {
    response: {
      id: request.id,
      kind: "anchored",
      placed: resolveAnchors({ units, anchors: request.anchors }),
    },
    transfer: [],
  };
}

export function createEngineHandler(): (
  request: EngineRequest,
) => Promise<EngineReply> {
  const corpora = new Map<string, readonly string[]>();
  const unitCorpora = new Map<string, readonly (readonly string[])[]>();
  return (request) => {
    switch (request.kind) {
      case "parse": {
        return Promise.resolve(parse(request));
      }
      case "find": {
        return Promise.resolve(find(request, corpora));
      }
      case "tokens": {
        return colour(request);
      }
      case "anchor": {
        return Promise.resolve(anchor(request, unitCorpora));
      }
    }
  };
}
