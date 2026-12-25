import {
  type ByteRange,
  type ConversationLimits,
  ConversationFollowDomainService,
  type FollowedPosition,
  type FollowStep,
} from "@repo/core/modules/conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Followed {
  sent: number;
  pending: number | null;
  tail: "none" | "kept" | "changed";
  size: number;
}

interface History {
  files: readonly Followed[];
}

const LIMITS: ConversationLimits = {
  copyLargestBytes: 6,
  chunkLargestBytes: 2,
};
const TAIL_BYTES = 65_536;
const LARGEST_SIZE = 8;
const TAILS = ["none", "kept", "changed"] as const;
const ENDS = [TAIL_BYTES - 1, TAIL_BYTES, TAIL_BYTES + 1];

const EVERY_FILE: Followed[] = Array.from({ length: 5 }, (_, sent) => sent)
  .flatMap((sent) =>
    [null, sent + 1, sent + 2].map((pending) => ({ sent, pending })),
  )
  .flatMap((position) =>
    TAILS.filter((tail) => tail === "none" || position.sent > 0).flatMap(
      (tail) =>
        Array.from({ length: LARGEST_SIZE + 1 }, (_, size) => ({
          ...position,
          tail,
          size,
        })),
    ),
  );

function stepOf({ sent, pending, tail, size }: Followed): FollowStep {
  if (size > LIMITS.copyLargestBytes) return { kind: "too-large" };
  const isShorter = size < sent || (pending !== null && size < pending);
  if (isShorter || tail === "changed") return { kind: "rewritten" };
  if (pending !== null) return { kind: "send", start: sent, end: pending };
  const added = size - sent;
  return added === 0
    ? { kind: "caught-up" }
    : {
        kind: "send",
        start: sent,
        end: added > LIMITS.chunkLargestBytes ? sent + 2 : size,
      };
}

function checkpointOf(file: Followed): string {
  const { kind } = stepOf(file);
  if (kind === "too-large" || kind === "rewritten") return kind;
  return file.pending === null ? "goes on" : "pending";
}

function tailStartOf(sent: number): number {
  return Math.max(0, sent - 1);
}

function model({ files }: History): Observation[] {
  return files.flatMap((file): Observation[] => [
    { checkpoint: checkpointOf(file), value: [file, stepOf(file)] },
    {
      checkpoint: "tail to check",
      value: [
        file,
        file.tail === "none" || file.size < file.sent
          ? null
          : { start: tailStartOf(file.sent), end: file.sent },
      ],
    },
    {
      checkpoint: "tail to keep",
      value: ENDS.map((end) => ({
        start: end <= TAIL_BYTES ? 0 : end - TAIL_BYTES,
        end,
      })),
    },
  ]);
}

function positionOf({ sent, pending, tail }: Followed): FollowedPosition {
  return {
    offset: sent,
    pendingEnd: pending,
    tail: tail === "none" ? null : { start: tailStartOf(sent), hash: "kept" },
  };
}

interface Follow {
  next: ConversationFollowDomainService["next"];
  tailToCheck: ConversationFollowDomainService["tailToCheck"];
  tailBefore: (end: number) => ByteRange;
}

const follow = new ConversationFollowDomainService();

const REAL: Follow = {
  next: (position, facts) => follow.next(position, facts),
  tailToCheck: (position, size) => follow.tailToCheck(position, size),
  tailBefore: (end) => follow.tailBefore(end),
};

function driverWith({
  next,
  tailToCheck,
  tailBefore,
}: Follow): Driver<History> {
  return ({ files }, observe) => {
    for (const file of files) {
      const position = positionOf(file);
      const checked = tailToCheck(position, file.size);
      const step = next(position, {
        size: file.size,
        tailHash: checked === null || file.tail === "none" ? null : file.tail,
        limits: LIMITS,
      });
      observe(checkpointOf(file), [file, step]);
      observe("tail to check", [file, checked]);
      observe(
        "tail to keep",
        ENDS.map((end) => tailBefore(end)),
      );
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "conversation follow",
  owns: [
    "packages/core/src/modules/conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service.ts",
  ],
  laws: [
    {
      id: "sends-no-conversation-over-the-limit",
      statement: "a file over the largest copy is too large, whatever was sent",
      authority:
        'ADR-0112: "A conversation over 256 MiB, the limit of the copy on the Mac, is not sent"; conversation-follow.spec "calls a file over 256 MiB too large, and one of 256 MiB not"',
    },
    {
      id: "a-rewritten-file-starts-a-new-copy",
      statement:
        "a file shorter than what was sent or is pending, or whose last bytes sent changed, is rewritten",
      authority:
        'ADR-0112: "A file shorter than what was sent, or whose last bytes sent changed, starts a new copy from byte 0"; conversation-follow.spec "calls a file shorter than what was sent or is pending rewritten"',
    },
    {
      id: "a-pending-chunk-is-sent-again-as-it-was",
      statement:
        "a pending chunk is sent again with the same first and last byte, even when the file grew",
      authority:
        'ADR-0112: "A chunk is written down as pending before it is sent, so a send cut by the network or a stop resends the same bytes"',
    },
    {
      id: "sends-only-what-the-file-added",
      statement:
        "a file that grew sends one chunk from the first byte not sent, no larger than a chunk may be, and a file that did not grow sends nothing",
      authority:
        'ADR-0112: "runs of at most 1 MiB of its bytes, from the first byte"; conversation upload GLOSSARY: "sends what the conversation file added since the last chunk the server stored, one chunk at a time"',
    },
    {
      id: "checks-the-last-bytes-sent",
      statement:
        "the bytes checked are those of the tail kept, up to the last byte sent, when the file still holds them, and the tail kept is the last 64 KiB before that byte or all of them",
      authority:
        'conversation upload GLOSSARY: "from the size of the file and the last bytes sent"; conversation-follow.spec "checks the tail sent last against the file, unless the file is shorter than what was sent", "keeps the last 64 KiB before an end as the tail, or less near the start"',
    },
  ],
  limits:
    "Works on byte counts with small limits: the bytes, their hash and the server's answers are the service oracle's.",
  checkpoints: {
    "too-large": "sends-no-conversation-over-the-limit",
    rewritten: "a-rewritten-file-starts-a-new-copy",
    pending: "a-pending-chunk-is-sent-again-as-it-was",
    "goes on": "sends-only-what-the-file-added",
    "tail to check": "checks-the-last-bytes-sent",
    "tail to keep": "checks-the-last-bytes-sent",
  },
  histories: fc.record({
    files: fc.array(fc.constantFrom(...EVERY_FILE), {
      minLength: 1,
      maxLength: 4,
    }),
  }),
  constructed: { "every chosen file": { files: EVERY_FILE } },
  model,
  driver: driverWith(REAL),
  reach: {
    states: ["too-large", "rewritten", "caught-up", "send"],
    classify: ({ files }) => files.map((file) => stepOf(file).kind),
  },
  calibrations: [
    {
      name: "a pending chunk grown with the file",
      laws: ["a-pending-chunk-is-sent-again-as-it-was"],
      driver: driverWith({
        ...REAL,
        next: (position, facts) => {
          const step = follow.next(position, facts);
          return step.kind === "send"
            ? { ...step, end: Math.min(facts.size, step.start + 2) }
            : step;
        },
      }),
    },
    {
      name: "a tail never checked",
      laws: ["a-rewritten-file-starts-a-new-copy"],
      driver: driverWith({
        ...REAL,
        next: (position, facts) =>
          follow.next({ ...position, tail: null }, facts),
      }),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Followed>(ORACLE, {
  starts: { "no file": null },
  actions: Object.fromEntries(
    EVERY_FILE.map((file) => [JSON.stringify(file), file]),
  ),
  history: ({ actions }) => ({ files: actions }),
  admissible: ({ actions }) => actions.length <= 1,
  state: null,
});
