import type { StoredLoadGroup } from "@repo/core/modules/load/domain/load-group/load-group.vo";
import {
  LoadUploadAggregate,
  type LoadUploadPosition,
} from "@repo/core/modules/load/domain/load-upload/load-upload.aggregate";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Action =
  | { kind: "store"; hour: number; group: StoredLoadGroup | null }
  | { kind: "share again"; hour: number };

interface History {
  since: number;
  actions: readonly Action[];
}

interface Position {
  hour: number;
  group: StoredLoadGroup | null;
}

interface Upload {
  since: number;
  sent: Position;
  changedAt: number;
}

const ORGANISATION = "0193f5a0-7c1e-7a00-8000-000000000001";
const MEMBER = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const TASK: StoredLoadGroup = { subject: "task", subjectId: "t", part: "all" };
const REPO: StoredLoadGroup = { subject: "repo", subjectId: "r", part: "all" };
const HOURS = 4;
const HOUR_MS = 3_600_000;
const STORED_LATER_MS = 1;

const EVERY_ACTION: Action[] = Array.from({ length: HOURS }, (_, hour) => [
  { kind: "share again" as const, hour },
  ...[null, TASK, REPO].map((group) => ({
    kind: "store" as const,
    hour,
    group,
  })),
]).flat();

function isPast(one: Position, other: Position): boolean {
  if (one.hour !== other.hour) return one.hour > other.hour;
  if (other.group === null) return one.group === null;
  return (
    one.group === null ||
    (one.group.subject === "task" && other.group.subject === "repo")
  );
}

function resumeOf({ since, sent }: Upload): Position {
  return since > sent.hour ? { hour: since, group: null } : sent;
}

function uploadsOf({ since, actions }: History): Upload[] {
  let upload: Upload = {
    since,
    sent: { hour: since, group: null },
    changedAt: since * HOUR_MS,
  };
  const uploads = [upload];
  for (const action of actions) {
    upload =
      action.kind === "store"
        ? {
            ...upload,
            sent: { hour: action.hour, group: action.group },
            changedAt: action.hour * HOUR_MS + STORED_LATER_MS,
          }
        : { ...upload, since: action.hour };
    uploads.push(upload);
  }
  return uploads;
}

function admissible({ since, actions }: History): Action[] {
  const kept: Action[] = [];
  let sharedSince = since;
  let sent: Position | null = null;
  for (const action of actions) {
    if (action.kind === "share again") {
      if (action.hour <= sharedSince) continue;
      sharedSince = action.hour;
    } else {
      const isSentAlready = sent !== null && !isPast(action, sent);
      if (action.hour < sharedSince || isSentAlready) continue;
      sent = action;
    }
    kept.push(action);
  }
  return kept;
}

function model(history: History): Observation[] {
  return uploadsOf(history).flatMap((upload) => [
    {
      checkpoint: "position",
      value: { sent: upload.sent, changedAt: upload.changedAt },
    },
    { checkpoint: "resumes", value: resumeOf(upload) },
    {
      checkpoint: "membership",
      value: {
        held: { organisationId: ORGANISATION, memberId: MEMBER },
        readBack: { organisationId: ORGANISATION, memberId: MEMBER },
      },
    },
  ]);
}

function read({ hour, group }: LoadUploadPosition): Position {
  return { hour: hour.getTime() / HOUR_MS, group };
}

type From = (upload: LoadUploadAggregate, since: Date) => LoadUploadPosition;

function driverWith(from: From): Driver<History> {
  return ({ since, actions }, observe) => {
    let sharedSince = new Date(since * HOUR_MS);
    const upload = LoadUploadAggregate.start({
      organisationId: ORGANISATION,
      memberId: MEMBER,
      since: sharedSince,
    });
    const observeUpload = (): void => {
      observe("position", {
        sent: read(upload.sent),
        changedAt: upload.updatedAt.getTime(),
      });
      observe("resumes", read(from(upload, sharedSince)));
      observe("membership", {
        held: {
          organisationId: upload.organisationId,
          memberId: upload.memberId,
        },
        readBack: LoadUploadAggregate.membershipOf(upload.id),
      });
    };
    observeUpload();
    for (const action of actions) {
      const hour = new Date(action.hour * HOUR_MS);
      if (action.kind === "share again") sharedSince = hour;
      else {
        upload.sentThrough(
          { hour, group: action.group },
          new Date(hour.getTime() + STORED_LATER_MS),
        );
      }
      observeUpload();
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "load upload position",
  owns: [
    "packages/core/src/modules/load/domain/load-upload/load-upload.aggregate.ts",
  ],
  laws: [
    {
      id: "names-the-last-roll-up-stored",
      statement:
        "the position is the hour and load group of the last roll-up the server stored, the group empty once the whole hour was, and before any the moment sharing began",
      authority:
        'ADR-0185: "keeps [...] the Load group of the last roll-up the server stored [...], empty once the whole hour was"; load GLOSSARY "Upload position"',
    },
    {
      id: "resumes-after-it-and-never-before-the-yes",
      statement:
        "an upload resumes right after the last roll-up stored, inside its hour included, or from the last yes when that is later",
      authority:
        'ADR-0171: "Hours that started before `since` are never sent, and saying no then yes again moves `since`"; docs/load-history.md: "the rows after the upload position, or from the yes when it is later"; load-upload.aggregate.spec "keeps the rest of an hour half sent when sharing starts at that very hour"',
    },
    {
      id: "one-position-per-membership",
      statement:
        "a position is that of one member of one organisation, both read back from its id",
      authority:
        'load GLOSSARY: "How far the Load upload of one membership went"; docs/load-history.md: "holds the upload position of that membership"',
    },
  ],
  limits:
    "Roll-ups are stored in the order they are sent and a new yes is later than the one before, as the upload service and the preference make them. An id with no separator is out of reach.",
  checkpoints: {
    position: "names-the-last-roll-up-stored",
    resumes: "resumes-after-it-and-never-before-the-yes",
    membership: "one-position-per-membership",
  },
  histories: fc
    .record({
      since: fc.nat(1),
      actions: fc.array(fc.constantFrom(...EVERY_ACTION), { maxLength: 12 }),
    })
    .map((history) => ({ ...history, actions: admissible(history) })),
  constructed: {
    "sharing starts again at an hour half sent": {
      since: 0,
      actions: [
        { kind: "store", hour: 1, group: REPO },
        { kind: "share again", hour: 1 },
        { kind: "store", hour: 1, group: TASK },
        { kind: "store", hour: 1, group: null },
        { kind: "share again", hour: 3 },
      ],
    },
  },
  model,
  driver: driverWith((upload, since) => upload.from(since)),
  reach: {
    states: ["inside an hour", "after an hour", "from the yes"],
    classify: (history) =>
      uploadsOf(history).map((upload) => {
        if (upload.since > upload.sent.hour) return "from the yes";
        return upload.sent.group === null ? "after an hour" : "inside an hour";
      }),
  },
  calibrations: [
    {
      name: "an upload that forgets the last yes",
      laws: ["resumes-after-it-and-never-before-the-yes"],
      driver: driverWith((upload) => upload.sent),
    },
    {
      name: "an upload by whole hours",
      laws: ["resumes-after-it-and-never-before-the-yes"],
      driver: driverWith((upload, since) => ({
        ...upload.from(since),
        group: null,
      })),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, number, Action>(ORACLE, {
  starts: { "from hour 0": 0, "from hour 1": 1 },
  actions: Object.fromEntries(
    EVERY_ACTION.map((action) => [JSON.stringify(action), action]),
  ),
  history: ({ start, actions }) => ({ since: start, actions }),
  admissible: ({ start, actions }) =>
    admissible({ since: start, actions }).length === actions.length,
  state: {
    model: (history) => uploadsOf(history).at(-1),
    observed: (trace) => trace.slice(-3).map(({ value }) => value),
  },
});
