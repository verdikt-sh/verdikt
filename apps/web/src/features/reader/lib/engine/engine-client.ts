import type { Placement } from "@repo/passage/resolve";

import type {
  AnchorRequest,
  AnchorSearch,
  EngineClient,
  EngineRequest,
  EngineResponse,
  EngineTransport,
  FindRequest,
  FindSearch,
  ParseInput,
  ParseRequest,
  TokensRequest,
} from "~/features/reader/lib/engine/engine-protocol";
import { type FindTally, tallyOf } from "~/features/reader/lib/find/tally";
import type { ParsedDocument } from "~/features/reader/lib/markdown/block";

type Entry<Value> = {
  promise: Promise<Value>;
  value: Value | null;
  weight: number;
};

type CacheLimits<Value> = {
  entries: number;
  weight: number;
  weigh: (value: Value) => number;
  known?: () => void;
};

type Waiting = {
  request: EngineRequest;
  settle: (response: EngineResponse | null) => void;
};

type Ask =
  | Omit<ParseRequest, "id">
  | Omit<TokensRequest, "id">
  | Omit<FindRequest, "id">
  | Omit<AnchorRequest, "id">;

type KeptKind = "find" | "anchor";

type Latest = { id: number; drop: () => void };

type KeptAsk<Value> = {
  kind: KeptKind;
  corpus: string;
  ask: (withCorpus: boolean) => Ask;
  read: (response: EngineResponse) => Value | null;
};

const CACHED_DOCUMENTS = 32;
const CACHED_COLOURINGS = 256;
const COLOURING_BYTES = 32 * 1024 * 1024;
const COLOUR_LIMIT = 512 * 1024;
const PARSE_TIMEOUT_MS = 5000;

function documentKey({
  fingerprint,
  folder,
}: Pick<ParseInput, "fingerprint" | "folder">): string {
  return `${folder}\n${fingerprint}`;
}

function failure(): Error {
  return new Error("The reader engine could not parse the document");
}

function createCache<Value>(limits: CacheLimits<Value>) {
  const entries = new Map<string, Entry<Value>>();
  let weight = 0;

  const drop = (key: string) => {
    weight -= entries.get(key)?.weight ?? 0;
    entries.delete(key);
  };

  const trim = () => {
    for (const oldest of entries.keys()) {
      if (entries.size <= limits.entries && weight <= limits.weight) break;
      drop(oldest);
    }
  };

  const touch = (key: string, entry: Entry<Value>) => {
    entries.delete(key);
    entries.set(key, entry);
  };

  return {
    read: (key: string, ask: () => Promise<Value>): Promise<Value> => {
      const known = entries.get(key);
      if (known !== undefined) {
        touch(key, known);
        return known.promise;
      }
      const promise = ask();
      const entry: Entry<Value> = { promise, value: null, weight: 0 };
      touch(key, entry);
      trim();
      promise.then(
        (value) => {
          if (entries.get(key) !== entry) return;
          entry.value = value;
          entry.weight = value === null ? 0 : limits.weigh(value);
          weight += entry.weight;
          trim();
          limits.known?.();
        },
        () => {
          if (entries.get(key) === entry) drop(key);
        },
      );
      return promise;
    },
    known: (key: string): Value | null => {
      const known = entries.get(key);
      const value = known?.value ?? null;
      if (known === undefined || value === null) return null;
      touch(key, known);
      return value;
    },
  };
}

export function createEngineClient(open: () => EngineTransport): EngineClient {
  const parsedListeners = new Set<() => void>();
  const documents = createCache<ParsedDocument>({
    entries: CACHED_DOCUMENTS,
    weight: Infinity,
    weigh: () => 0,
    known: () => {
      for (const listener of parsedListeners) listener();
    },
  });
  const colourings = createCache<Uint32Array | null>({
    entries: CACHED_COLOURINGS,
    weight: COLOURING_BYTES,
    weigh: (tokens) => tokens?.byteLength ?? 0,
  });
  const waiting = new Map<number, Waiting>();
  const held = new Set<string>();
  const latest = new Map<KeptKind, Latest>();
  let transport: EngineTransport | null = null;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  let nextId = 1;

  const stopWatching = () => {
    if (watchdog !== null) clearTimeout(watchdog);
    watchdog = null;
  };

  const close = () => {
    stopWatching();
    held.clear();
    transport?.close();
    transport = null;
  };

  const failAll = () => {
    close();
    for (const pending of waiting.values()) pending.settle(null);
    waiting.clear();
  };

  const receive = (response: EngineResponse) => {
    const pending = waiting.get(response.id);
    if (pending === undefined) return;
    waiting.delete(response.id);
    stopWatching();
    watch();
    pending.settle(response);
  };

  const connected = (): EngineTransport => {
    if (transport !== null) return transport;
    const opened = open();
    opened.onResponse(receive);
    opened.onFailure(() => {
      if (transport === opened) failAll();
    });
    transport = opened;
    return opened;
  };

  const giveUp = () => {
    const [stuck] = waiting.entries();
    close();
    if (stuck === undefined) return;
    waiting.delete(stuck[0]);
    stuck[1].settle(null);
    for (const pending of waiting.values()) connected().send(pending.request);
    watch();
  };

  const watch = () => {
    if (watchdog === null && waiting.size > 0) {
      watchdog = setTimeout(giveUp, PARSE_TIMEOUT_MS);
    }
  };

  const send = (ask: Ask, settle: Waiting["settle"]): number | null => {
    const request: EngineRequest = { ...ask, id: nextId };
    nextId += 1;
    waiting.set(request.id, { request, settle });
    try {
      connected().send(request);
    } catch {
      waiting.delete(request.id);
      settle(null);
      return null;
    }
    watch();
    return request.id;
  };

  const supersede = (kind: KeptKind) => {
    const previous = latest.get(kind);
    if (previous === undefined) return;
    latest.delete(kind);
    waiting.delete(previous.id);
    previous.drop();
    stopWatching();
    watch();
  };

  const kept = <Value>(asked: KeptAsk<Value>): Promise<Value | null> => {
    const { kind, corpus } = asked;
    supersede(kind);
    const sentBefore = held.has(corpus);
    return new Promise<Value | null>((resolve) => {
      const mine: Latest = {
        id: 0,
        drop: () => {
          resolve(null);
        },
      };
      const id = send(asked.ask(!sentBefore), (response) => {
        if (latest.get(kind) === mine) latest.delete(kind);
        const value = response === null ? null : asked.read(response);
        if (value !== null) {
          resolve(value);
        } else if (sentBefore && response?.kind === "failed") {
          held.delete(corpus);
          resolve(kept(asked));
        } else {
          resolve(null);
        }
      });
      if (id === null) return;
      if (!sentBefore) held.add(corpus);
      mine.id = id;
      latest.set(kind, mine);
    });
  };

  const find = (search: FindSearch): Promise<FindTally | null> =>
    kept({
      kind: "find",
      corpus: search.corpus,
      ask: (withCorpus) => ({
        kind: "find",
        corpus: search.corpus,
        parts: withCorpus ? search.parts() : null,
        query: search.query,
      }),
      read: (response) =>
        response.kind === "found"
          ? tallyOf(response.rows, response.counts)
          : null,
    });

  const anchors = (
    search: AnchorSearch,
  ): Promise<readonly (Placement | null)[] | null> =>
    kept({
      kind: "anchor",
      corpus: search.corpus,
      ask: (withCorpus) => ({
        kind: "anchor",
        corpus: search.corpus,
        units: withCorpus ? search.units() : null,
        anchors: search.anchors,
      }),
      read: (response) =>
        response.kind === "anchored" ? response.placed : null,
    });

  return {
    parse: (document) =>
      documents.read(
        documentKey(document),
        () =>
          new Promise<ParsedDocument>((resolve, reject) => {
            send({ kind: "parse", ...document }, (response) => {
              if (response?.kind === "parsed") resolve(response.document);
              else reject(failure());
            });
          }),
      ),
    parsed: (document) => documents.known(documentKey(document)),
    onParsed: (listener) => {
      parsedListeners.add(listener);
      return () => {
        parsedListeners.delete(listener);
      };
    },
    tokens: ({ key, language, code }) => {
      if (code.length > COLOUR_LIMIT) return Promise.resolve(null);
      return colourings.read(
        key,
        () =>
          new Promise<Uint32Array | null>((resolve) => {
            send({ kind: "tokens", language, code }, (response) => {
              resolve(response?.kind === "tokens" ? response.tokens : null);
            });
          }),
      );
    },
    knownTokens: (key) => colourings.known(key),
    find,
    anchors,
    warm: () => {
      connected();
    },
  };
}
