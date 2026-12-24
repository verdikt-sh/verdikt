import { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import type {
  ConversationTail,
  ConversationUploadRefusal,
  ConversationUploadState,
} from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { ranked } from "@repo/core/test-utils/oracle-exhaustive";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Place {
  sessionId: string;
  taskId: string;
  file: string;
}

type Untimed =
  | { kind: "send"; bytes: number }
  | { kind: "store" }
  | { kind: "restart" }
  | { kind: "refuse"; refusal: ConversationUploadRefusal }
  | { kind: "grow too large" }
  | { kind: "lose the file" }
  | { kind: "keep again"; place: Place };

type Action = Untimed & { at: number };

interface History {
  startedAt: number;
  actions: readonly Action[];
}

interface Copy {
  copyId: string;
  offset: number;
  nextSeq: number;
  pendingEnd: number | null;
  tail: ConversationTail | null;
}

interface ModelUpload {
  place: Place;
  copy: Copy;
  copies: number;
  state: ConversationUploadState;
  refusal: ConversationUploadRefusal | null;
  createdAt: number;
  updatedAt: number;
}

const OWNER = { orgId: "org", owner: "ada" };
const CONVERSATION = "conversation";
const FIRST_PLACE: Place = {
  sessionId: "session-1",
  taskId: "task-1",
  file: "/kept/one.jsonl",
};
const OTHER_PLACE: Place = {
  sessionId: "session-2",
  taskId: "task-2",
  file: "/kept/two.jsonl",
};
const OWNERS = [
  OWNER,
  { ...OWNER, orgId: "other org" },
  { ...OWNER, owner: "grace" },
];

function copyAt(copies: number): string {
  return `copy-${String(copies)}`;
}

function tailAt(end: number): ConversationTail {
  return { start: Math.max(0, end - 1), hash: `hash to ${String(end)}` };
}

function firstBytes(copies: number): Copy {
  return {
    copyId: copyAt(copies),
    offset: 0,
    nextSeq: 0,
    pendingEnd: null,
    tail: null,
  };
}

function started({ startedAt }: History): ModelUpload {
  return {
    place: FIRST_PLACE,
    copy: firstBytes(1),
    copies: 1,
    state: "following",
    refusal: null,
    createdAt: startedAt,
    updatedAt: startedAt,
  };
}

function follows({ state }: ModelUpload): boolean {
  return state === "following";
}

const ALLOWED: Handlers<Action, ModelUpload, boolean> = {
  send: (upload) => follows(upload) && upload.copy.pendingEnd === null,
  store: (upload) => follows(upload) && upload.copy.pendingEnd !== null,
  restart: follows,
  refuse: (upload) => follows(upload) && upload.copy.pendingEnd !== null,
  "grow too large": follows,
  "lose the file": follows,
  "keep again": () => true,
};

const NEXT: Handlers<Action, ModelUpload, Partial<ModelUpload>> = {
  send: ({ copy }, { bytes }) => ({
    copy: { ...copy, pendingEnd: copy.offset + bytes },
  }),
  store: ({ copy }) => {
    const offset = copy.pendingEnd ?? 0;
    return {
      copy: {
        copyId: copy.copyId,
        offset,
        nextSeq: copy.nextSeq + 1,
        pendingEnd: null,
        tail: tailAt(offset),
      },
    };
  },
  restart: ({ copies }) => ({
    copies: copies + 1,
    copy: firstBytes(copies + 1),
  }),
  refuse: ({ copy }, { refusal }) => ({
    state: "refused",
    refusal,
    copy: { ...copy, pendingEnd: null },
  }),
  "grow too large": ({ copy }) => ({
    state: "too-large",
    copy: { ...copy, pendingEnd: null },
  }),
  "lose the file": () => ({ state: "missing" }),
  "keep again": ({ state }, { place }) => ({
    place,
    state: state === "missing" ? "following" : state,
  }),
};

function after(upload: ModelUpload, action: Action): ModelUpload {
  return {
    ...upload,
    ...dispatch(NEXT, { subject: upload, action }),
    updatedAt: action.at,
  };
}

function admissible(history: History): Action[] {
  const kept: Action[] = [];
  let upload = started(history);
  for (const action of history.actions) {
    if (!dispatch(ALLOWED, { subject: upload, action })) continue;
    kept.push(action);
    upload = after(upload, action);
  }
  return kept;
}

function uploadsOf(history: History): ModelUpload[] {
  let upload = started(history);
  const uploads = [upload];
  for (const action of history.actions) {
    upload = after(upload, action);
    uploads.push(upload);
  }
  return uploads;
}

function shown(upload: ModelUpload): object {
  return {
    ...OWNER,
    conversationId: CONVERSATION,
    ...upload.place,
    ...upload.copy,
    state: upload.state,
    refusal: upload.refusal,
    isFollowing: upload.state === "following",
    belongsTo: [true, false, false],
    createdAt: upload.createdAt,
    updatedAt: upload.updatedAt,
  };
}

function model(history: History): Observation[] {
  return uploadsOf(history).map((upload, index) => ({
    checkpoint: history.actions[index - 1]?.kind ?? "follow",
    value: shown(upload),
  }));
}

function read(upload: ConversationUploadAggregate): object {
  return {
    orgId: upload.orgId,
    owner: upload.owner,
    conversationId: upload.conversationId,
    sessionId: upload.sessionId,
    taskId: upload.taskId,
    file: upload.file,
    copyId: upload.copyId,
    offset: upload.offset,
    nextSeq: upload.nextSeq,
    pendingEnd: upload.pendingEnd,
    tail: upload.tail,
    state: upload.state,
    refusal: upload.refusal,
    isFollowing: upload.isFollowing,
    belongsTo: OWNERS.map((owner) => upload.belongsTo(owner)),
    createdAt: upload.createdAt.getTime(),
    updatedAt: upload.updatedAt.getTime(),
  };
}

interface Subject {
  upload: ConversationUploadAggregate;
  copies: number;
}

type Applied = Handlers<Action, Subject, void>;

const APPLY: Applied = {
  send: ({ upload }, { bytes, at }) => {
    upload.pending(upload.offset + bytes, new Date(at));
  },
  store: ({ upload }, { at }) => {
    const end = upload.pendingEnd ?? 0;
    upload.stored({ end, tail: tailAt(end) }, new Date(at));
  },
  restart: (subject, { at }) => {
    subject.copies += 1;
    subject.upload.restart(copyAt(subject.copies), new Date(at));
  },
  refuse: ({ upload }, { refusal, at }) => {
    upload.refuse(refusal, new Date(at));
  },
  "grow too large": ({ upload }, { at }) => {
    upload.tooLarge(new Date(at));
  },
  "lose the file": ({ upload }, { at }) => {
    upload.missing(new Date(at));
  },
  "keep again": ({ upload }, { place, at }) => {
    upload.keptAgain(place, new Date(at));
  },
};

function driverWith(apply: Applied): Driver<History> {
  return ({ startedAt, actions }, observe) => {
    const upload = ConversationUploadAggregate.follow({
      id: "upload",
      owner: OWNER,
      kept: { conversationId: CONVERSATION, ...FIRST_PLACE },
      copyId: copyAt(1),
      at: new Date(startedAt),
    });
    const subject: Subject = { upload, copies: 1 };
    observe("follow", read(upload));
    for (const action of actions) {
      dispatch(apply, { subject, action });
      observe(action.kind, read(upload));
    }
  };
}

const UNTIMED: Readonly<Record<string, Untimed>> = {
  "send 1 byte": { kind: "send", bytes: 1 },
  "send 2 bytes": { kind: "send", bytes: 2 },
  store: { kind: "store" },
  restart: { kind: "restart" },
  "refuse for its hash": { kind: "refuse", refusal: "hash-mismatch" },
  "refuse for a conflict": { kind: "refuse", refusal: "conflict" },
  "grow too large": { kind: "grow too large" },
  "lose the file": { kind: "lose the file" },
  "keep again": { kind: "keep again", place: FIRST_PLACE },
  "keep again elsewhere": { kind: "keep again", place: OTHER_PLACE },
};

const FIRST_INSTANT = 1_000_000;

function timed(untimed: readonly Untimed[]): History {
  return {
    startedAt: FIRST_INSTANT,
    actions: untimed.map((action, index) => ({
      ...action,
      at: FIRST_INSTANT + index + 1,
    })),
  };
}

const ORACLE: Oracle<History> = {
  name: "conversation upload",
  owns: [
    "packages/core/src/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate.ts",
  ],
  laws: [
    {
      id: "follows-from-the-first-byte",
      statement:
        "a conversation recorded for the first time is followed from its first byte, for one member of one organisation alone",
      authority:
        'ADR-0112: "from the first byte"; conversation upload GLOSSARY: "The sending of one of a member\'s conversations to the server, which this device follows until the server refuses it, the file is too large, or the file is gone"',
    },
    {
      id: "writes-a-chunk-down-before-it-is-sent",
      statement:
        "a chunk about to be sent is written down as pending, and what was sent does not move",
      authority:
        'ADR-0112: "A chunk is written down as pending before it is sent, so a send cut by the network or a stop resends the same bytes"',
    },
    {
      id: "the-chunks-of-a-copy-follow-one-another",
      statement:
        "a stored chunk moves the copy to its last byte and to the next number, keeps its last bytes to check and leaves nothing pending",
      authority:
        'ADR-0112: "put end to end in the order of their numbers, the chunks of a copy give the file back", "requires the next number and the next byte of the member\'s own copy"',
    },
    {
      id: "a-new-copy-starts-at-byte-0",
      statement:
        "a new copy has its own id and starts from byte 0 at number 0, with nothing pending and no bytes to check",
      authority:
        'ADR-0112: "starts a new copy from byte 0, and the old copy stays on the server as it was sent"',
    },
    {
      id: "a-refusal-settles-the-upload",
      statement:
        "a conversation refused by the server or grown too large is followed no more, with its refusal if there is one and nothing pending",
      authority:
        'conversation upload GLOSSARY: "a hash mismatch or a second conflict in a row leaves it refused, a file over 256 MiB leaves it too large"; ADR-0112: "the app stops sending a conversation refused for its bytes or its size"',
    },
    {
      id: "a-missing-file-waits-to-be-kept-again",
      statement:
        "a conversation whose file is gone is followed no more, and is followed again where it stopped once kept again, while one refused or too large stays so",
      authority:
        'conversation upload GLOSSARY: "leaves the upload missing [...] until the conversation is kept again with its file back"',
    },
  ],
  limits:
    "Actions come in the order the upload service makes them: one chunk is pending at a time, and nothing is sent of a conversation not followed. The service, the file and the server are the service oracle's.",
  checkpoints: {
    follow: "follows-from-the-first-byte",
    send: "writes-a-chunk-down-before-it-is-sent",
    store: "the-chunks-of-a-copy-follow-one-another",
    restart: "a-new-copy-starts-at-byte-0",
    refuse: "a-refusal-settles-the-upload",
    "grow too large": "a-refusal-settles-the-upload",
    "lose the file": "a-missing-file-waits-to-be-kept-again",
    "keep again": "a-missing-file-waits-to-be-kept-again",
  },
  histories: fc
    .array(fc.constantFrom(...Object.values(UNTIMED)), { maxLength: 14 })
    .map((untimed) => {
      const history = timed(untimed);
      return { ...history, actions: admissible(history) };
    }),
  constructed: {
    "a file gone while a chunk is pending, then back": timed([
      { kind: "send", bytes: 2 },
      { kind: "store" },
      { kind: "send", bytes: 1 },
      { kind: "lose the file" },
      { kind: "keep again", place: OTHER_PLACE },
      { kind: "store" },
    ]),
    "a conflict, a new copy, then a second conflict": timed([
      { kind: "send", bytes: 2 },
      { kind: "restart" },
      { kind: "send", bytes: 2 },
      { kind: "refuse", refusal: "conflict" },
      { kind: "keep again", place: FIRST_PLACE },
    ]),
  },
  model,
  driver: driverWith(APPLY),
  reach: {
    states: [
      "following",
      "pending",
      "stored twice",
      "second copy",
      "refused",
      "too-large",
      "missing",
      "missing with a chunk pending",
    ],
    classify: (history) =>
      uploadsOf(history).flatMap(({ state, copy, copies }) => [
        state,
        ...(copy.pendingEnd === null ? [] : ["pending"]),
        ...(copy.nextSeq === 2 ? ["stored twice"] : []),
        ...(copies === 2 ? ["second copy"] : []),
        ...(state === "missing" && copy.pendingEnd !== null
          ? ["missing with a chunk pending"]
          : []),
      ]),
  },
  calibrations: [
    {
      name: "a new copy under the id of the old one",
      laws: ["a-new-copy-starts-at-byte-0"],
      driver: driverWith({
        ...APPLY,
        restart: ({ upload }, { at }) => {
          upload.restart(upload.copyId, new Date(at));
        },
      }),
    },
    {
      name: "a file lost for good",
      laws: ["a-missing-file-waits-to-be-kept-again"],
      driver: driverWith({
        ...APPLY,
        "keep again": ({ upload }, { place, at }) => {
          const wasMissing = upload.state === "missing";
          upload.keptAgain(place, new Date(at));
          if (wasMissing) upload.missing(new Date(at));
        },
      }),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Untimed>(ORACLE, {
  starts: { "a conversation kept for the first time": null },
  actions: UNTIMED,
  history: ({ actions }) => timed(actions),
  admissible: ({ actions }) =>
    admissible(timed(actions)).length === actions.length,
  state: {
    model: (history) =>
      ranked(uploadsOf(history).at(-1), (value) => value >= FIRST_INSTANT),
    observed: (trace) =>
      ranked(trace.at(-1)?.value, (value) => value >= FIRST_INSTANT),
  },
});
