import { gunzipSync } from "node:zlib";

import { Test } from "@nestjs/testing";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CONVERSATION_FILE_PORT } from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import type { CHUNK_REFUSALS } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.catalog";
import type {
  ConversationUploadOwner,
  SentConversationChunk,
} from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import { ConversationChunkDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-chunk/conversation-chunk.domain-service";
import {
  ConversationFollowDomainService,
  type FollowCheck,
  type FollowedPosition,
  type FollowStep,
} from "@repo/core/modules/conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service";
import { PastPaceDomainService } from "@repo/core/modules/conversation-upload/domain/services/past-pace/past-pace.domain-service";
import { ConversationUploadMapper } from "@repo/core/modules/conversation-upload/mappers/conversation-upload.mapper";
import { ChunkDeliveryService } from "@repo/core/modules/conversation-upload/services/chunk-delivery/chunk-delivery.service";
import { ConversationBeginningService } from "@repo/core/modules/conversation-upload/services/conversation-beginning/conversation-beginning.service";
import { ConversationPastService } from "@repo/core/modules/conversation-upload/services/conversation-past/conversation-past.service";
import { ConversationSendService } from "@repo/core/modules/conversation-upload/services/conversation-send/conversation-send.service";
import { ConversationUploadService } from "@repo/core/modules/conversation-upload/services/conversation-upload/conversation-upload.service";
import { CopyDeletionService } from "@repo/core/modules/conversation-upload/services/copy-deletion/copy-deletion.service";
import { MaskedChunkService } from "@repo/core/modules/conversation-upload/services/masked-chunk/masked-chunk.service";
import { MaskedPlacesService } from "@repo/core/modules/conversation-upload/services/masked-places/masked-places.service";
import { PastSendService } from "@repo/core/modules/conversation-upload/services/past-send/past-send.service";
import { ServerRoomService } from "@repo/core/modules/conversation-upload/services/server-room/server-room.service";
import { SideUploadService } from "@repo/core/modules/conversation-upload/services/side-upload/side-upload.service";
import { WantedSendService } from "@repo/core/modules/conversation-upload/services/wanted-send/wanted-send.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { SendingChangedEvent } from "@repo/core/modules/device-storage/domain/sending-state/sending-changed.event";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  ConversationChunkUpload,
  PutConversationChunkRefusal,
  ServerAnswer,
  ServerConversationUploadsPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerUnreachableException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { SizedConversationFile } from "@repo/core/test-utils/conversation-upload-testing";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Observe,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Answer =
  | "unreachable"
  | "answer-lost"
  | "store-full"
  | "hash-mismatch"
  | "quit-while-sending"
  | "grows-while-sending"
  | "rewritten-while-sending";

interface Trouble {
  call: { at: number; answer: Answer } | null;
  save: number | null;
}

type Action =
  | { kind: "append"; size: number }
  | { kind: "rewrite"; size: number }
  | { kind: "cut"; size: number }
  | { kind: "swell" }
  | { kind: "remove" }
  | { kind: "move" }
  | { kind: "changeSession" }
  | { kind: "secrets"; readable: boolean }
  | { kind: "kept"; times: number; trouble: Trouble }
  | { kind: "checked"; trouble: Trouble }
  | { kind: "taken"; takes: boolean; trouble: Trouble }
  | { kind: "restart"; days: number; locked: boolean; trouble: Trouble };

interface History {
  size: number;
  actions: Action[];
}

const KIB = 1024;
const MIB = KIB * KIB;
const COPY_LARGEST = 256 * MIB;
const SECOND_MS = 1000;
const DAY_MS = 86_400_000;
const FOLLOWED_DAYS = 30;
const MOST_CALLS = 200;
const MOST_PAST_CHUNKS = 4;
const RUNS = 100;

const ORG = "0190a3c2-7b1e-7c00-8000-0000000000a1";
const MEMBER = "0190a3c2-7b1e-7c00-8000-0000000000a2";
const TASK = "0190a3c2-7b1e-7c00-8000-0000000000a3";
const CONVERSATION = "0190a3c2-7b1e-7c00-8000-0000000000a4";

const CALM: Trouble = { call: null, save: null };

const LAWS: Law[] = [
  {
    id: "sends-what-the-file-added",
    statement:
      "each call carries the next run of at most 1 MiB the server does not have, a range written down as pending goes again as it was, and a file cut or rewritten below what was sent starts a new copy from its first byte; none is sent while the flow secrets cannot be read",
    authority:
      'conversation-upload GLOSSARY: "a send cut by the network or by a stop of the app sends the same bytes again", "A file shorter than what was sent, or whose last bytes sent no longer match, starts a new copy from its first byte"; ADR-0112: "runs of at most 1 MiB of its bytes, from the first byte"; ADR-0209: "no conversation upload leaves until it is read again"',
  },
  {
    id: "follows-until-it-settles",
    statement:
      "the upload is followed until the server refuses its bytes or conflicts twice, the file is too large, or the file is gone, and a missing one is followed again once it is kept",
    authority:
      'conversation-upload GLOSSARY "Conversation upload" and "a hash mismatch or a second conflict in a row leaves it refused, a file over 256 MiB leaves it too large"',
  },
  {
    id: "server-copy-gives-the-file-back",
    statement:
      "put end to end in the order of their numbers, the chunks of the copy the upload follows give the file back whenever the upload is caught up",
    authority:
      'ADR-0112: "put end to end in the order of their numbers, the chunks of a copy give the file back"',
  },
  {
    id: "sends-the-past-once-turned-on",
    statement:
      "nothing is sent while conversations are not taken, and once they are again the conversation goes whole, whatever its age, at most four chunks a round, before its past counts as sent",
    authority:
      'conversation-upload GLOSSARY "Past conversation"; ADR-0355: "at most four chunks a round"',
  },
  {
    id: "one-chunk-at-a-time",
    statement: "no chunk is sent while another is in flight",
    authority: 'ADR-0112: "sends one chunk at a time"',
  },
];

const LIMITS =
  "One conversation of one member, over a repository in memory that stores the mapped rows and a server that judges a chunk as ChunkDomainService of apps/server does, without pruning. No flow secret is set, only the reading of them fails: what the mask hides is left to the service spec. A rewrite always changes the last 64 KiB sent, since one that keeps them is not seen, by design. A file that changes between its size and its bytes being read is left to the service spec, and several organisations and members too. No task was returned to Personal, so no deletion of copies is asked: that is left to the spec of CopyDeletionService. The files beside the conversation are left to the spec of SideUploadService.";

const size = fc.oneof(
  { weight: 5, arbitrary: fc.integer({ min: 1, max: 300 }) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(64 * KIB, 64 * KIB + 1, 200 * KIB),
  },
  { weight: 2, arbitrary: fc.constantFrom(MIB, MIB + 1, 2 * MIB + 5) },
);

const trouble: fc.Arbitrary<Trouble> = fc.record({
  call: fc.option(
    fc.record({
      at: fc.nat(2),
      answer: fc.constantFrom<Answer>(
        "unreachable",
        "unreachable",
        "answer-lost",
        "answer-lost",
        "store-full",
        "hash-mismatch",
        "quit-while-sending",
        "grows-while-sending",
        "rewritten-while-sending",
      ),
    }),
    { freq: 2, nil: null },
  ),
  save: fc.option(fc.nat(5), { freq: 1, nil: null }),
});

const kept = fc.record({
  kind: fc.constant("kept" as const),
  times: fc.integer({ min: 1, max: 2 }),
  trouble,
});

const histories: fc.Arbitrary<History> = fc.record({
  size,
  actions: fc.array(
    fc.oneof(
      { weight: 5, arbitrary: kept },
      {
        weight: 3,
        arbitrary: fc.record({ kind: fc.constant("append" as const), size }),
      },
      {
        weight: 1,
        arbitrary: fc.record({ kind: fc.constant("rewrite" as const), size }),
      },
      {
        weight: 1,
        arbitrary: fc.record({ kind: fc.constant("cut" as const), size }),
      },
      {
        weight: 1,
        arbitrary: fc.constantFrom<Action>(
          { kind: "swell" },
          { kind: "remove" },
          { kind: "move" },
          { kind: "move" },
          { kind: "changeSession" },
          { kind: "secrets", readable: false },
          { kind: "secrets", readable: true },
        ),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          kind: fc.constant("checked" as const),
          trouble,
        }),
      },
      {
        weight: 3,
        arbitrary: fc.record({
          kind: fc.constant("taken" as const),
          takes: fc.boolean(),
          trouble,
        }),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          kind: fc.constant("restart" as const),
          days: fc.constantFrom(0, 0, 20, FOLLOWED_DAYS, FOLLOWED_DAYS + 1),
          locked: fc.boolean(),
          trouble,
        }),
      },
    ),
    { minLength: 1, maxLength: 10 },
  ),
});

interface ModelFile {
  version: number;
  size: number;
  swollen: boolean;
}

interface ModelRow {
  file: string;
  session: number;
  copy: number;
  offset: number;
  seq: number;
  pending: number | null;
  version: number | null;
  state: "following" | "refused" | "too-large" | "missing";
  refusal: "hash-mismatch" | "conflict" | null;
  updatedAt: number;
}

interface ModelChunk {
  start: number;
  length: number;
  version: number;
}

interface Model {
  files: Map<string, ModelFile>;
  file: string;
  moves: number;
  versions: number;
  session: number;
  now: number;
  row: ModelRow | null;
  copies: number;
  named: number[];
  server: Map<number, { session: number; chunks: ModelChunk[] }>;
  calls: object[];
  saves: number;
  trouble: Trouble;
  due: boolean;
  reconciled: boolean;
  storeFull: boolean;
  closed: boolean;
  secretsReadable: boolean;
  takes: boolean;
  past: "none" | "owed" | "failed";
  listed: { file: string; session: number } | null;
  states: Set<string>;
}

function ignore(): void {
  return undefined;
}

class SaveFailed extends Error {}

function fileName(moves: number): string {
  return `/conversations/${String(moves)}.jsonl`;
}

function modelSave(model: Model, row: ModelRow): void {
  const at = model.saves;
  model.saves += 1;
  if (at === model.trouble.save) {
    model.states.add("could not write its position");
    throw new SaveFailed();
  }
  model.row = { ...row };
}

function modelKeep(model: Model): void {
  const known = model.row;
  const row: ModelRow =
    known === null
      ? {
          file: model.file,
          session: model.session,
          copy: (model.copies += 1),
          offset: 0,
          seq: 0,
          pending: null,
          version: null,
          state: "following",
          refusal: null,
          updatedAt: model.now,
        }
      : {
          ...known,
          file: model.file,
          session: model.session,
          state: known.state === "missing" ? "following" : known.state,
          updatedAt: model.now,
        };
  if (known !== null && known.file !== row.file) {
    model.states.add("kept in another file");
  }
  try {
    modelSave(model, row);
    model.due = true;
  } catch (error) {
    if (!(error instanceof SaveFailed)) throw error;
  }
}

function sizeOf(file: ModelFile): number {
  return file.swollen ? COPY_LARGEST + 1 : file.size;
}

function judged(
  model: Model,
  { row, chunk }: { row: ModelRow; chunk: ModelChunk },
): "stored" | "conflict" {
  const held = model.server.get(row.copy) ?? {
    session: row.session,
    chunks: [],
  };
  const same = held.chunks[row.seq];
  const end = held.chunks.reduce((sum, { length }) => sum + length, 0);
  if (held.session !== row.session) return "conflict";
  if (same !== undefined) {
    const already =
      same.start === chunk.start &&
      same.length === chunk.length &&
      same.version === chunk.version;
    model.states.add(
      already ? "sent a stored chunk again" : "conflicted with a stored chunk",
    );
    return already ? "stored" : "conflict";
  }
  if (row.seq !== held.chunks.length || chunk.start !== end) return "conflict";
  held.chunks.push(chunk);
  model.server.set(row.copy, held);
  return "stored";
}

function modelCall(
  model: Model,
  { row, chunk }: { row: ModelRow; chunk: ModelChunk },
): SentConversationChunk | null {
  if (!model.named.includes(row.copy)) model.named.push(row.copy);
  const at = model.calls.push({
    copy: model.named.indexOf(row.copy),
    session: row.session,
    seq: row.seq,
    ...chunk,
  });
  const fault =
    model.trouble.call?.at === at - 1 ? model.trouble.call.answer : null;
  if (fault !== null) model.states.add(fault);
  const file = model.files.get(row.file);
  if (fault === "grows-while-sending" && file !== undefined) file.size += 7;
  if (fault === "rewritten-while-sending" && file !== undefined) {
    file.version = model.versions += 1;
  }
  if (fault === "quit-while-sending") model.closed = true;
  if (fault === "unreachable") return null;
  if (fault === "store-full" || fault === "hash-mismatch") return fault;
  const answer = judged(model, { row, chunk });
  return fault === "answer-lost" ? null : answer;
}

function modelReplaced(row: ModelRow, file: ModelFile): boolean {
  return (
    sizeOf(file) < (row.pending ?? row.offset) ||
    (row.version !== null && row.version !== file.version)
  );
}

function modelSends(model: Model, pace: { asks: number } | null): boolean {
  return (
    !model.closed &&
    !model.storeFull &&
    (pace === null || pace.asks < MOST_PAST_CHUNKS)
  );
}

function modelUpload(
  model: Model,
  { row, pace }: { row: ModelRow; pace: { asks: number } | null },
): "go-on" | "stop" {
  let conflicted = false;
  const change = (changes: Partial<ModelRow>): void => {
    Object.assign(row, changes, { updatedAt: model.now });
    modelSave(model, row);
  };
  const restart = (): void => {
    model.states.add("started a new copy");
    change({
      copy: (model.copies += 1),
      offset: 0,
      seq: 0,
      pending: null,
      version: null,
    });
  };
  while (modelSends(model, pace)) {
    const file = model.files.get(row.file);
    if (file === undefined) {
      model.states.add("missing");
      change({ state: "missing" });
      return "go-on";
    }
    const length = sizeOf(file);
    if (length > COPY_LARGEST) {
      model.states.add("too large");
      change({ state: "too-large", pending: null });
      return "go-on";
    }
    if (modelReplaced(row, file)) {
      restart();
      continue;
    }
    if (row.pending === null && length === row.offset) return "go-on";
    if (row.pending !== null) model.states.add("sent a pending range again");
    const end = row.pending ?? Math.min(length, row.offset + MIB);
    if (row.pending === null) change({ pending: end });
    if (!model.secretsReadable) {
      model.states.add("waited for the flow secrets");
      return "stop";
    }
    const { version } = file;
    if (pace !== null) pace.asks += 1;
    const answer = modelCall(model, {
      row,
      chunk: { start: row.offset, length: end - row.offset, version },
    });
    if (answer === null) return "stop";
    if (answer === "store-full") {
      model.storeFull = true;
      return "stop";
    }
    if (answer === "stored") {
      change({ offset: end, seq: row.seq + 1, pending: null, version });
    } else if (answer === "conflict" && !conflicted) {
      conflicted = true;
      restart();
    } else {
      change({
        state: "refused",
        refusal: answer === "conflict" ? "conflict" : "hash-mismatch",
        pending: null,
      });
      return "go-on";
    }
  }
  return "stop";
}

function modelPast(model: Model): void {
  if (model.past !== "owed") return;
  model.listed ??= { file: model.file, session: model.session };
  const { listed } = model;
  const file = model.files.get(listed.file);
  const known = model.row;
  try {
    if (
      file !== undefined &&
      known?.state !== "refused" &&
      known?.state !== "too-large"
    ) {
      const row: ModelRow = known ?? {
        file: listed.file,
        session: listed.session,
        copy: (model.copies += 1),
        offset: 0,
        seq: 0,
        pending: null,
        version: null,
        state: "following",
        refusal: null,
        updatedAt: model.now,
      };
      if (known === null) {
        modelSave(model, row);
      } else if (known.file !== listed.file || known.state === "missing") {
        modelSave(model, {
          ...known,
          file: listed.file,
          session: listed.session,
          state: "following",
          updatedAt: model.now,
        });
      }
      const sent = modelUpload(model, {
        row: { ...(model.row ?? row) },
        pace: { asks: 0 },
      });
      if (sent === "stop") return;
      model.states.add("sent the past");
    }
    model.past = "none";
  } catch (error) {
    if (!(error instanceof SaveFailed)) throw error;
    model.past = "failed";
  }
}

function modelRound(model: Model): void {
  if (modelLive(model) === "go-on") modelPast(model);
}

function modelLive(model: Model): "go-on" | "stop" {
  if (model.closed || model.storeFull || !model.takes) return "stop";
  if (!model.reconciled) {
    model.reconciled = true;
    const since = model.now - FOLLOWED_DAYS * DAY_MS;
    if (model.row?.state === "following") {
      if (model.row.updatedAt >= since) model.due = true;
      else model.states.add("left after 30 days");
    }
  }
  if (!model.due || model.row === null) return "go-on";
  try {
    if (
      model.row.state === "following" &&
      modelUpload(model, { row: { ...model.row }, pace: null }) === "stop"
    ) {
      return "stop";
    }
  } catch (error) {
    if (!(error instanceof SaveFailed)) throw error;
  }
  model.due = false;
  return "go-on";
}

function begin(subject: Model, given: Trouble): void {
  subject.trouble = given;
  subject.calls = [];
  subject.saves = 0;
}

const MODEL: Handlers<Action, Model, void> = {
  append: ({ files, file }, action) => {
    const known = files.get(file);
    if (known !== undefined) known.size += action.size;
  },
  rewrite: (model, action) => {
    model.files.set(model.file, {
      version: (model.versions += 1),
      size: action.size,
      swollen: false,
    });
  },
  cut: ({ files, file }, action) => {
    const known = files.get(file);
    if (known !== undefined) known.size = Math.min(known.size, action.size);
  },
  swell: ({ files, file }) => {
    const known = files.get(file);
    if (known !== undefined) known.swollen = true;
  },
  remove: ({ files, file }) => {
    files.delete(file);
  },
  move: (model) => {
    const known = model.files.get(model.file);
    model.file = fileName((model.moves += 1));
    if (known !== undefined) {
      model.files.set(model.file, { ...known, swollen: false });
    }
  },
  changeSession: (model) => {
    model.session += 1;
  },
  secrets: (model, { readable }) => {
    model.secretsReadable = readable;
  },
  kept: (model, { times, trouble: given }) => {
    begin(model, given);
    if (model.closed) return;
    for (let time = 0; time < times; time += 1) modelKeep(model);
    for (let time = 0; time < times; time += 1) modelRound(model);
  },
  checked: (model, { trouble: given }) => {
    begin(model, given);
    if (model.closed) return;
    model.storeFull = false;
    modelRound(model);
  },
  taken: (model, { takes, trouble: given }) => {
    begin(model, given);
    if (takes && !model.takes) {
      model.past = "owed";
      model.listed = null;
    }
    model.takes = takes;
    if (!takes) model.states.add("not taken");
    if (!model.closed) modelRound(model);
  },
  restart: (model, { days, locked, trouble: given }) => {
    begin(model, given);
    model.now += days * DAY_MS;
    model.closed = false;
    model.storeFull = false;
    model.due = false;
    model.reconciled = false;
    if (model.past === "failed") model.past = "owed";
    model.listed = null;
    if (locked) model.states.add("started with the keychain unreadable");
    else modelRound(model);
    modelRound(model);
  },
};

function copyGivesBack({ row, files, server }: Model): boolean {
  const file = row === null ? undefined : files.get(row.file);
  const chunks = row === null ? [] : (server.get(row.copy)?.chunks ?? []);
  return (
    file !== undefined &&
    !file.swollen &&
    chunks.reduce((sum, { length }) => sum + length, 0) === file.size &&
    chunks.every(({ version }) => version === file.version)
  );
}

function simulate(history: History): {
  observations: Observation[];
  states: string[];
} {
  const model: Model = {
    files: new Map([
      [fileName(0), { version: 0, size: history.size, swollen: false }],
    ]),
    file: fileName(0),
    moves: 0,
    versions: 0,
    session: 0,
    now: 0,
    row: null,
    copies: 0,
    named: [],
    server: new Map(),
    calls: [],
    saves: 0,
    trouble: CALM,
    due: false,
    reconciled: false,
    storeFull: false,
    closed: false,
    secretsReadable: true,
    takes: true,
    past: "none",
    listed: null,
    states: new Set(),
  };
  const observations: Observation[] = [];
  for (const action of history.actions) {
    model.now += SECOND_MS;
    dispatch(MODEL, { subject: model, action });
    const { row } = model;
    if (!("trouble" in action)) continue;
    const isGivenBack = copyGivesBack(model);
    if (isGivenBack) model.states.add("caught up");
    observations.push(
      { checkpoint: "calls", value: model.calls },
      {
        checkpoint: "upload",
        value:
          row === null
            ? null
            : {
                state: row.state,
                refusal: row.refusal,
                file: row.file,
                session: row.session,
                offset: row.offset,
                seq: row.seq,
                pending: row.pending,
              },
      },
      { checkpoint: "server-copy", value: isGivenBack },
      { checkpoint: "past", value: model.past !== "none" },
      { checkpoint: "in-flight", value: model.calls.length > 0 ? 1 : 0 },
    );
  }
  return { observations, states: [...model.states] };
}

class MemoryUploads implements ConversationUploadRepositoryPort {
  public saves = 0;
  public failAt: number | null = null;
  private readonly mapper = new ConversationUploadMapper();
  private readonly rows = new Map<
    string,
    ReturnType<ConversationUploadMapper["toPersistence"]>
  >();

  public findAll(): Promise<ConversationUploadAggregate[]> {
    return Promise.resolve(
      [...this.rows.values()].map((row) => this.mapper.toDomain(row)),
    );
  }

  public async getById(
    id: string,
  ): Promise<ConversationUploadAggregate | null> {
    return (await this.findAll()).find((upload) => upload.id === id) ?? null;
  }

  public async findOfConversation(
    owner: ConversationUploadOwner,
    conversationId: string,
  ): Promise<ConversationUploadAggregate | null> {
    return (
      (await this.findAll()).find(
        (upload) =>
          upload.belongsTo(owner) && upload.conversationId === conversationId,
      ) ?? null
    );
  }

  public async findOfSessions(
    sessionIds: readonly string[],
  ): Promise<ConversationUploadAggregate[]> {
    return (await this.findAll()).filter(({ sessionId }) =>
      sessionIds.includes(sessionId),
    );
  }

  public async findFollowedSince(
    owner: ConversationUploadOwner,
    since: Date,
  ): Promise<ConversationUploadAggregate[]> {
    return (await this.findAll()).filter(
      (upload) =>
        upload.belongsTo(owner) &&
        upload.isFollowing &&
        upload.updatedAt >= since,
    );
  }

  public save(
    uploads:
      | ConversationUploadAggregate
      | readonly ConversationUploadAggregate[],
  ): Promise<void> {
    const at = this.saves;
    this.saves += 1;
    if (at === this.failAt) {
      return Promise.reject(new Error("disk I/O error"));
    }
    for (const upload of [uploads].flat()) {
      this.rows.set(upload.id, this.mapper.toPersistence(upload));
    }
    return Promise.resolve();
  }

  public delete(upload: ConversationUploadAggregate): Promise<boolean> {
    return Promise.resolve(this.rows.delete(upload.id));
  }

  public async deleteOfTask({
    taskId,
    orgId,
  }: {
    taskId: string;
    orgId: string;
  }): Promise<void> {
    for (const upload of await this.findAll()) {
      if (upload.orgId === orgId && upload.taskId === taskId) {
        this.rows.delete(upload.id);
      }
    }
  }

  public async deleteOfOrganisation(orgId: string): Promise<void> {
    for (const upload of await this.findAll()) {
      if (upload.orgId === orgId) this.rows.delete(upload.id);
    }
  }

  public async deleteOutside(orgIds: readonly string[]): Promise<void> {
    for (const upload of await this.findAll()) {
      if (!orgIds.includes(upload.orgId)) this.rows.delete(upload.id);
    }
  }
}

interface HeldCopy {
  sessionId: string;
  chunks: { start: number; hash: string; raw: Uint8Array }[];
}

interface ChunkCall {
  send: (
    uploads: ServerConversationUploadsPort,
    session: SessionKey,
  ) => Promise<
    ServerAnswer<SentConversationChunk, PutConversationChunkRefusal>
  >;
  refusals: typeof CHUNK_REFUSALS;
}

class JudgingServer {
  public calls: object[] = [];
  public fault: Trouble["call"] = null;
  public locked = false;
  public mostInFlight = 0;
  public whileSending: (answer: Answer) => void = () => undefined;
  private inFlight = 0;
  private readonly copies = new Map<string, HeldCopy>();
  private readonly named: string[] = [];

  public unlock(): void {
    this.locked = false;
  }

  public hasUnreadableSession() {
    return Promise.resolve(this.locked);
  }

  public connections() {
    return Promise.resolve(this.locked ? [] : [{ orgId: ORG }]);
  }

  public connection() {
    return Promise.resolve({ orgId: ORG, link: "reachable" });
  }

  public membership() {
    return Promise.resolve({ organisationId: ORG, memberId: MEMBER });
  }

  public offers(): boolean {
    return true;
  }

  public bytesOf(copyId: string): Uint8Array {
    return Buffer.concat(
      (this.copies.get(copyId)?.chunks ?? []).map(({ raw }) => raw),
    );
  }

  public async callConversationUploads({ send, refusals }: ChunkCall) {
    const session = { origin: "https://verdikt.northwind.dev", token: "token" };
    const answer = await send(
      {
        putChunk: (_session, chunk) => this.putChunk(chunk),
        deleteCopies: () => Promise.reject(new Error("no deletion is played")),
      },
      session,
    );
    if (answer.ok) return answer.value;
    if (answer.failure !== "refused" || answer.reason === "busy") {
      throw new ServerUnreachableException("cut");
    }
    return refusals[answer.reason]().value;
  }

  private async putChunk(
    chunk: ConversationChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>> {
    this.inFlight += 1;
    this.mostInFlight = Math.max(this.mostInFlight, this.inFlight);
    await Promise.resolve();
    this.inFlight -= 1;
    const answer = this.answerTo(chunk);
    if (answer === "unreachable") return { ok: false, failure: answer };
    return answer === "stored"
      ? { ok: true, value: null }
      : { ok: false, failure: "refused", reason: answer };
  }

  private answerTo(
    chunk: ConversationChunkUpload,
  ): SentConversationChunk | "unreachable" {
    const raw = gunzipSync(chunk.gzip);
    if (!this.named.includes(chunk.copyId)) this.named.push(chunk.copyId);
    const at = this.calls.push({
      copy: this.named.indexOf(chunk.copyId),
      session: Number(chunk.sessionId),
      seq: chunk.seq,
      start: chunk.start,
      length: raw.length,
      version: raw[0],
    });
    if (at > MOST_CALLS) throw new Error("the upload never ends");
    const fault = this.fault?.at === at - 1 ? this.fault.answer : null;
    if (fault !== null) this.whileSending(fault);
    if (fault === "unreachable") return fault;
    if (fault === "store-full" || fault === "hash-mismatch") return fault;
    const answer = this.judge(chunk, raw);
    return fault === "answer-lost" ? "unreachable" : answer;
  }

  private judge(
    chunk: ConversationChunkUpload,
    raw: Uint8Array,
  ): "stored" | "conflict" {
    const { start, hash, sessionId } = chunk;
    const copy = this.copies.get(chunk.copyId) ?? { sessionId, chunks: [] };
    if (copy.sessionId !== sessionId) return "conflict";
    const held = copy.chunks[chunk.seq];
    if (held !== undefined) {
      return held.start === start && held.hash === hash ? "stored" : "conflict";
    }
    if (
      chunk.seq !== copy.chunks.length ||
      start !== this.bytesOf(chunk.copyId).length
    ) {
      return "conflict";
    }
    copy.chunks.push({ start, hash, raw });
    this.copies.set(chunk.copyId, copy);
    return "stored";
  }
}

class AnsweringStorage {
  public taking = true;
  private asked = 0;
  private sent = 0;

  public answer(takes: boolean): void {
    if (takes && !this.taking) this.asked += 1;
    this.taking = takes;
  }

  public get isPastOwed(): boolean {
    return this.asked > this.sent;
  }

  public takes(): Promise<boolean> {
    return Promise.resolve(this.taking);
  }

  public pastOwed(): Promise<number | null> {
    return Promise.resolve(this.taking && this.isPastOwed ? this.asked : null);
  }

  public pastSent({ asked }: { asked: number }): Promise<void> {
    this.sent = asked;
    return Promise.resolve();
  }
}

interface World {
  clock: { ms: number };
  files: SizedConversationFile;
  sizes: Map<string, { version: number; size: number; swollen: boolean }>;
  file: string;
  moves: number;
  versions: number;
  session: number;
  uploads: MemoryUploads;
  server: JudgingServer;
  secrets: { readable: boolean };
  storage: AnsweringStorage;
  located: { session: number; file: string };
  service: ConversationUploadService;
  quitting: Promise<void>;
  start: () => Promise<ConversationUploadService>;
}

function write(world: World, file: string): void {
  const known = world.sizes.get(file);
  if (known === undefined) return;
  world.files.write(file, new Uint8Array(known.size).fill(known.version));
}

function arm({ uploads, server }: World, given: Trouble): void {
  uploads.saves = 0;
  uploads.failAt = given.save;
  server.calls = [];
  server.fault = given.call;
  server.mostInFlight = 0;
}

const DRIVER: Handlers<Action, World, Promise<void> | void> = {
  append: (world, action) => {
    const known = world.sizes.get(world.file);
    if (known === undefined) return;
    known.size += action.size;
    write(world, world.file);
  },
  rewrite: (world, action) => {
    world.sizes.set(world.file, {
      version: (world.versions += 1),
      size: action.size,
      swollen: false,
    });
    write(world, world.file);
  },
  cut: (world, action) => {
    const known = world.sizes.get(world.file);
    if (known === undefined) return;
    known.size = Math.min(known.size, action.size);
    write(world, world.file);
  },
  swell: (world) => {
    const known = world.sizes.get(world.file);
    if (known !== undefined) known.swollen = true;
  },
  remove: (world) => {
    world.sizes.delete(world.file);
    void world.files.remove(world.file);
  },
  move: (world) => {
    const known = world.sizes.get(world.file);
    world.file = fileName((world.moves += 1));
    if (known === undefined) return;
    world.sizes.set(world.file, { ...known, swollen: false });
    write(world, world.file);
  },
  changeSession: (world) => {
    world.session += 1;
  },
  secrets: (world, { readable }) => {
    world.secrets.readable = readable;
  },
  kept: async (world, { times, trouble: given }) => {
    arm(world, given);
    const event = new ConversationKeptEvent(
      TASK,
      String(world.session),
      CONVERSATION,
      world.file,
    );
    await Promise.all(
      Array.from({ length: times }, () => world.service.handle(event)),
    );
    await world.quitting;
  },
  checked: async (world, { trouble: given }) => {
    arm(world, given);
    await world.service.handle(new ServerCheckedEvent(ORG));
    await world.quitting;
  },
  taken: async (world, { takes, trouble: given }) => {
    arm(world, given);
    world.storage.answer(takes);
    await world.service.handle(new SendingChangedEvent(ORG));
    await world.quitting;
  },
  restart: async (world, { days, locked, trouble: given }) => {
    await world.service.beforeApplicationShutdown();
    arm(world, given);
    world.clock.ms += days * DAY_MS;
    const service = await world.start();
    Object.assign(world, { service });
    world.server.locked = locked;
    service.onApplicationBootstrap();
    if (locked) {
      await service.handle(new ServerStateChangedEvent(ORG, true));
      world.server.unlock();
    }
    await service.handle(new ServerStateChangedEvent(ORG, true));
    await world.quitting;
  },
};

class PretendingFile extends SizedConversationFile {
  public constructor(private readonly sizesOf: World["sizes"]) {
    super();
  }

  public override size(file: string): Promise<number | null> {
    return this.sizesOf.get(file)?.swollen === true
      ? Promise.resolve(COPY_LARGEST + 1)
      : super.size(file);
  }
}

async function worldOf(
  history: History,
  follow: ConversationFollowDomainService,
): Promise<World> {
  const sizes: World["sizes"] = new Map([
    [fileName(0), { version: 0, size: history.size, swollen: false }],
  ]);
  const clock = { ms: 0 };
  const files = new PretendingFile(sizes);
  const uploads = new MemoryUploads();
  const server = new JudgingServer();
  const secrets = { readable: true };
  const storage = new AnsweringStorage();
  const located = { session: 0, file: fileName(0) };
  const start = async (): Promise<ConversationUploadService> => {
    const module = await Test.createTestingModule({
      providers: [
        ConversationUploadService,
        ConversationChunkDomainService,
        ConversationBeginningService,
        MaskedChunkService,
        ConversationSendService,
        PastSendService,
        WantedSendService,
        ChunkDeliveryService,
        CopyDeletionService,
        ServerRoomService,
        PastPaceDomainService,
        ConversationPastService,
        { provide: DeviceStorageService, useValue: storage },
        {
          provide: CoreConfigService,
          useValue: {
            hasDataFolder: () => true,
            dataPath: (name: string) => `/verdikt/${name}`,
          },
        },
        {
          provide: SideUploadService,
          useValue: {
            caughtUp: () => "go-on",
            drain: () => Promise.resolve("done"),
          },
        },
        {
          provide: SyncService,
          useValue: {
            returnedTasksInOrganisationAgain: () => Promise.resolve([]),
            tasksWithCopiesToDelete: () => Promise.resolve([]),
          },
        },
        {
          provide: MaskedPlacesService,
          useValue: { recall: () => Promise.resolve("known") },
        },
        {
          provide: FlowSecretService,
          useValue: {
            byteMask: () =>
              Promise.resolve(
                secrets.readable
                  ? {
                      since: null,
                      reach: 0,
                      bytes: (bytes: Uint8Array) => bytes,
                    }
                  : null,
              ),
          },
        },
        { provide: ConversationFollowDomainService, useValue: follow },
        { provide: CONVERSATION_UPLOAD_REPOSITORY, useValue: uploads },
        { provide: CONVERSATION_FILE_PORT, useValue: files },
        { provide: ServerService, useValue: server },
        {
          provide: TaskService,
          useValue: {
            sharedOwnerOf: () => Promise.resolve({ orgId: ORG }),
            owners: () =>
              Promise.resolve([{ taskId: TASK, orgId: ORG, owner: MEMBER }]),
          },
        },
        {
          provide: SessionService,
          useValue: {
            conversationHistory: () => ({
              ofTasks: () =>
                Promise.resolve([
                  {
                    taskId: TASK,
                    sessionId: String(located.session),
                    conversationId: CONVERSATION,
                    file: located.file,
                  },
                ]),
              unpackKept: () => Promise.resolve(false),
            }),
          },
        },
        {
          provide: ClockService,
          useValue: new ClockService({
            now: () => new Date(clock.ms),
            elapsed: () => clock.ms,
            timeZone: () => "UTC",
            timer: () => ({ cancel: ignore }),
          }),
        },
        {
          provide: LoggingService,
          useValue: {
            child: () => ({ info: ignore, warn: ignore, error: ignore }),
          },
        },
      ],
    }).compile();
    return module.get(ConversationUploadService);
  };
  const world: World = {
    clock,
    files,
    sizes,
    file: fileName(0),
    moves: 0,
    versions: 0,
    session: 0,
    uploads,
    server,
    secrets,
    storage,
    located,
    service: await start(),
    quitting: Promise.resolve(),
    start,
  };
  write(world, world.file);
  return world;
}

async function troubleWhileSending(
  world: World,
  answer: Answer,
): Promise<void> {
  if (answer === "quit-while-sending") {
    await world.service.beforeApplicationShutdown();
  }
}

async function observeWorld(world: World, observe: Observe): Promise<void> {
  const { uploads, server, files } = world;
  const upload = (await uploads.findAll()).at(0) ?? null;
  const length = upload === null ? null : await files.size(upload.file);
  const isWhole =
    upload !== null &&
    length !== null &&
    length <= COPY_LARGEST &&
    Buffer.compare(
      server.bytesOf(upload.copyId),
      await files.read(upload.file, { start: 0, length }),
    ) === 0;
  observe("calls", server.calls);
  observe(
    "upload",
    upload === null
      ? null
      : {
          state: upload.state,
          refusal: upload.refusal,
          file: upload.file,
          session: Number(upload.sessionId),
          offset: upload.offset,
          seq: upload.nextSeq,
          pending: upload.pendingEnd,
        },
  );
  observe("server-copy", isWhole);
  observe("past", world.storage.isPastOwed);
  observe("in-flight", server.mostInFlight);
}

function driverWith(
  follow: () => ConversationFollowDomainService,
): Driver<History> {
  return async (history, observe) => {
    const world = await worldOf(history, follow());
    let sending = world.file;
    world.server.whileSending = (answer) => {
      const known = world.sizes.get(sending);
      if (known !== undefined && answer === "grows-while-sending") {
        known.size += 7;
        write(world, sending);
      }
      if (known !== undefined && answer === "rewritten-while-sending") {
        known.version = world.versions += 1;
        write(world, sending);
      }
      world.quitting = troubleWhileSending(world, answer);
    };
    for (const action of history.actions) {
      world.clock.ms += SECOND_MS;
      sending =
        action.kind === "kept"
          ? world.file
          : ((await world.uploads.findAll()).at(0)?.file ?? world.file);
      Object.assign(world.located, {
        session: world.session,
        file: world.file,
      });
      await dispatch(DRIVER, { subject: world, action });
      if ("trouble" in action) await observeWorld(world, observe);
    }
  };
}

class ForgetsThePendingRange extends ConversationFollowDomainService {
  public override next(
    position: FollowedPosition,
    check: FollowCheck,
  ): FollowStep {
    return super.next({ ...position, pendingEnd: null }, check);
  }
}

class TrustsTheLastBytes extends ConversationFollowDomainService {
  public override next(
    position: FollowedPosition,
    check: FollowCheck,
  ): FollowStep {
    return super.next({ ...position, tail: null }, check);
  }
}

const ORACLE: Oracle<History> = {
  name: "conversation upload",
  owns: [
    "packages/core/src/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate.ts",
    "packages/core/src/modules/conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service.ts",
    "packages/core/src/modules/conversation-upload/services/conversation-upload/conversation-upload.service.ts",
    "packages/core/src/modules/conversation-upload/services/masked-chunk/masked-chunk.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    calls: "sends-what-the-file-added",
    upload: "follows-until-it-settles",
    "server-copy": "server-copy-gives-the-file-back",
    past: "sends-the-past-once-turned-on",
    "in-flight": "one-chunk-at-a-time",
  },
  histories,
  constructed: {
    "a chunk that waits for the flow secrets, then goes": {
      size: 100,
      actions: [
        { kind: "secrets", readable: false },
        { kind: "kept", times: 1, trouble: CALM },
        { kind: "append", size: 50 },
        { kind: "secrets", readable: true },
        { kind: "checked", trouble: CALM },
      ],
    },
    "a stored chunk whose answer is lost, then a longer file in its place": {
      size: 100,
      actions: [
        {
          kind: "kept",
          times: 1,
          trouble: { call: { at: 0, answer: "answer-lost" }, save: null },
        },
        { kind: "rewrite", size: 300 },
        { kind: "checked", trouble: CALM },
      ],
    },
    "a stored chunk the device could not write down, sent again once kept": {
      size: 100,
      actions: [
        { kind: "kept", times: 1, trouble: { call: null, save: 2 } },
        { kind: "append", size: 50 },
        { kind: "checked", trouble: CALM },
        { kind: "kept", times: 1, trouble: CALM },
      ],
    },
    "a conversation that moves to another file and grows there": {
      size: 100,
      actions: [
        { kind: "kept", times: 1, trouble: CALM },
        { kind: "move" },
        { kind: "append", size: 40 },
        { kind: "kept", times: 1, trouble: CALM },
      ],
    },
    "a session that changes twice while the answers are lost": {
      size: 2 * MIB,
      actions: [
        {
          kind: "kept",
          times: 2,
          trouble: { call: { at: 1, answer: "answer-lost" }, save: null },
        },
        { kind: "changeSession" },
        { kind: "kept", times: 1, trouble: CALM },
      ],
    },
    "a missing file that is back, then kept again": {
      size: 100,
      actions: [
        { kind: "kept", times: 1, trouble: CALM },
        { kind: "remove" },
        { kind: "kept", times: 1, trouble: CALM },
        { kind: "rewrite", size: 120 },
        { kind: "checked", trouble: CALM },
        { kind: "kept", times: 1, trouble: CALM },
      ],
    },
    "a position kept again every 20 days while the server is out of reach": {
      size: 100,
      actions: [
        {
          kind: "kept",
          times: 1,
          trouble: { call: { at: 0, answer: "unreachable" }, save: null },
        },
        {
          kind: "restart",
          days: 20,
          locked: true,
          trouble: { call: { at: 0, answer: "unreachable" }, save: null },
        },
        {
          kind: "kept",
          times: 1,
          trouble: { call: { at: 0, answer: "unreachable" }, save: null },
        },
        { kind: "restart", days: 20, locked: true, trouble: CALM },
      ],
    },
    "a file too large, then small again": {
      size: 100,
      actions: [
        {
          kind: "kept",
          times: 1,
          trouble: { call: { at: 0, answer: "unreachable" }, save: null },
        },
        { kind: "swell" },
        { kind: "checked", trouble: CALM },
        { kind: "rewrite", size: 10 },
        { kind: "kept", times: 1, trouble: CALM },
      ],
    },
    "a file rewritten while its first chunk is on its way": {
      size: MIB + 1,
      actions: [
        {
          kind: "kept",
          times: 1,
          trouble: {
            call: { at: 0, answer: "rewritten-while-sending" },
            save: null,
          },
        },
      ],
    },
    "a conversation left for 31 days while conversations are not taken": {
      size: 100,
      actions: [
        { kind: "taken", takes: false, trouble: CALM },
        { kind: "kept", times: 1, trouble: CALM },
        {
          kind: "restart",
          days: FOLLOWED_DAYS + 1,
          locked: false,
          trouble: CALM,
        },
        { kind: "taken", takes: true, trouble: CALM },
      ],
    },
    "a past cut twice, then turned off and on": {
      size: 2 * MIB + 5,
      actions: [
        { kind: "taken", takes: false, trouble: CALM },
        {
          kind: "taken",
          takes: true,
          trouble: { call: { at: 1, answer: "answer-lost" }, save: null },
        },
        { kind: "taken", takes: false, trouble: CALM },
        {
          kind: "taken",
          takes: true,
          trouble: { call: { at: 0, answer: "unreachable" }, save: null },
        },
        { kind: "checked", trouble: CALM },
      ],
    },
    "a position left for 31 days": {
      size: 100,
      actions: [
        {
          kind: "kept",
          times: 1,
          trouble: { call: { at: 0, answer: "unreachable" }, save: null },
        },
        {
          kind: "restart",
          days: FOLLOWED_DAYS + 1,
          locked: false,
          trouble: CALM,
        },
        { kind: "kept", times: 1, trouble: CALM },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(() => new ConversationFollowDomainService()),
  reach: {
    states: [
      "caught up",
      "could not write its position",
      "kept in another file",
      "sent a stored chunk again",
      "conflicted with a stored chunk",
      "sent a pending range again",
      "started a new copy",
      "waited for the flow secrets",
      "missing",
      "too large",
      "left after 30 days",
      "started with the keychain unreadable",
      "unreachable",
      "answer-lost",
      "store-full",
      "hash-mismatch",
      "quit-while-sending",
      "grows-while-sending",
      "rewritten-while-sending",
      "not taken",
      "sent the past",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "an upload that forgets the pending range",
      laws: ["sends-what-the-file-added", "follows-until-it-settles"],
      driver: driverWith(() => new ForgetsThePendingRange()),
    },
    {
      name: "an upload that does not check the last bytes sent",
      laws: ["sends-what-the-file-added", "follows-until-it-settles"],
      driver: driverWith(() => new TrustsTheLastBytes()),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

function keptWith(given: Partial<Trouble>): Action {
  return { kind: "kept", times: 1, trouble: { ...CALM, ...given } };
}

function answering(answer: Answer): Partial<Trouble> {
  return { call: { at: 0, answer } };
}

exhaustiveSuite<History, number, Action>(ORACLE, {
  starts: { "a file of 100 bytes": 100, "a file of two chunks": MIB + 1 },
  actions: {
    append: { kind: "append", size: 50 },
    "append a chunk and more": { kind: "append", size: MIB + 1 },
    "rewrite shorter": { kind: "rewrite", size: 10 },
    "rewrite longer": { kind: "rewrite", size: 300 },
    cut: { kind: "cut", size: 10 },
    "grow past the limit": { kind: "swell" },
    remove: { kind: "remove" },
    move: { kind: "move" },
    "change its session": { kind: "changeSession" },
    "lock the flow secrets": { kind: "secrets", readable: false },
    "unlock the flow secrets": { kind: "secrets", readable: true },
    keep: keptWith({}),
    "keep twice at once": { kind: "kept", times: 2, trouble: CALM },
    "keep, server out of reach": keptWith(answering("unreachable")),
    "keep, answer lost": keptWith(answering("answer-lost")),
    "keep, server full": keptWith(answering("store-full")),
    "keep, hash refused": keptWith(answering("hash-mismatch")),
    "keep, quit while it sends": keptWith(answering("quit-while-sending")),
    "keep, the file grows as it sends": keptWith(
      answering("grows-while-sending"),
    ),
    "keep, the file rewritten as it sends": keptWith(
      answering("rewritten-while-sending"),
    ),
    "keep, the first write refused": keptWith({ save: 0 }),
    "keep, the range not written": keptWith({ save: 1 }),
    "keep, the position not written": keptWith({ save: 2 }),
    "check the server": { kind: "checked", trouble: CALM },
    "turn conversations off": { kind: "taken", takes: false, trouble: CALM },
    "turn conversations on": { kind: "taken", takes: true, trouble: CALM },
    restart: { kind: "restart", days: 0, locked: false, trouble: CALM },
    "restart on the last day": {
      kind: "restart",
      days: FOLLOWED_DAYS,
      locked: true,
      trouble: CALM,
    },
    "restart after 31 days": {
      kind: "restart",
      days: FOLLOWED_DAYS + 1,
      locked: false,
      trouble: CALM,
    },
  },
  history: ({ start, actions }) => ({ size: start, actions: [...actions] }),
  admissible: null,
  state: null,
});
