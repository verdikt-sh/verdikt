import {
  LoadGroupVO,
  type StoredLoadGroup,
} from "@repo/core/modules/load/domain/load-group/load-group.vo";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Timed {
  at: number;
  group: StoredLoadGroup;
}

interface History {
  groups: readonly Timed[];
}

const SUBJECTS = ["app", "repo", "task"];
const PARTS = ["all", "session", "script", "container", "other"];
const NEWER = "newer";
const IDS = ["", "0195f0c4-5b7a-7000-8000-0000000000a1", "acme/shop"];
const INSTANTS = [0, Date.UTC(2026, 11, 7, 11)];

const EVERY_GROUP: Timed[] = INSTANTS.flatMap((at) =>
  ["", ...SUBJECTS, NEWER].flatMap((subject) =>
    IDS.flatMap((subjectId) =>
      ["", ...PARTS, NEWER].map((part) => ({
        at,
        group: { subject, subjectId, part },
      })),
    ),
  ),
);

const REFUSAL = "a load group needs a subject and a part";

function checkpointOf({ subject, part }: StoredLoadGroup): string {
  if (subject === "" || part === "") return "refused";
  return SUBJECTS.includes(subject) && PARTS.includes(part)
    ? "known"
    : "unknown";
}

function model({ groups }: History): Observation[] {
  return groups.flatMap(({ at, group }): Observation[] => {
    const checkpoint = checkpointOf(group);
    if (checkpoint === "refused") return [{ checkpoint, value: REFUSAL }];
    return [
      { checkpoint, value: checkpoint === "known" ? group : null },
      { checkpoint: "read back", value: { at, group } },
    ];
  });
}

type KeyOf = (group: LoadGroupVO, at: Date) => string;

function driverWith(keyOf: KeyOf): Driver<History> {
  return ({ groups }, observe) => {
    for (const { at, group } of groups) {
      try {
        const held = new LoadGroupVO(group);
        observe(checkpointOf(group), held.known());
        const read = LoadGroupVO.ofTimedKey(keyOf(held, new Date(at)));
        observe(
          "read back",
          read === null
            ? null
            : { at: read.at.getTime(), group: read.group.stored },
        );
      } catch (error) {
        observe("refused", error instanceof Error ? error.message : error);
      }
    }
  };
}

const name = fc
  .string({ minLength: 1, maxLength: 32 })
  .filter((text) => !text.includes("/"));

const ORACLE: Oracle<History> = {
  name: "load group",
  owns: ["packages/core/src/modules/load/domain/load-group/load-group.vo.ts"],
  laws: [
    {
      id: "has-a-subject-and-a-part",
      statement: "a load group with no subject or no part is refused",
      authority:
        'load GLOSSARY "Load group": "The task, repo or Verdikt itself that a process\'s load is counted for, with the Part of it the process belongs to"; ADR-0185: "any `subject` and `part` of 1 to 32 characters"',
    },
    {
      id: "knows-its-own-groups-only",
      statement:
        "a group is known when its subject and its part are ones this app names, and unknown otherwise",
      authority:
        'ADR-0185: "the device still sends only the groups it knows, and leaves out a roll-up whose group it cannot read"; docs/load-history.md: "`app`, `repo` or `task`", "`all`, `session`, `script`, `container` or `other`"',
    },
    {
      id: "one-key-per-time-and-group",
      statement:
        "the key of a time and a group gives both back, so two of them never share a key",
      authority:
        'docs/load-history.md: "one row per minute and Load group", "one row per ended hour and group"',
    },
  ],
  limits:
    "Reads only the keys the app writes: a key that is not one is a question no source answers. No subject or part holds a slash.",
  checkpoints: {
    refused: "has-a-subject-and-a-part",
    known: "knows-its-own-groups-only",
    unknown: "knows-its-own-groups-only",
    "read back": "one-key-per-time-and-group",
  },
  histories: fc.record({
    groups: fc.array(
      fc.record({
        at: fc.nat(2_000_000_000_000),
        group: fc.record(
          {
            subject: fc.oneof(fc.constantFrom(...SUBJECTS), name),
            subjectId: fc.string({ maxLength: 40 }),
            part: fc.oneof(fc.constantFrom(...PARTS), name),
          },
          { noNullPrototype: true },
        ),
      }),
      { minLength: 1, maxLength: 5 },
    ),
  }),
  constructed: { "every chosen group": { groups: EVERY_GROUP } },
  model,
  driver: driverWith((group, at) => group.timedKey(at)),
  reach: {
    states: ["refused", "known", "unknown"],
    classify: ({ groups }) => groups.map(({ group }) => checkpointOf(group)),
  },
  calibrations: [
    {
      name: "a key without its subject's id",
      laws: ["one-key-per-time-and-group"],
      driver: driverWith((group, at) =>
        new LoadGroupVO({ ...group.stored, subjectId: "" }).timedKey(at),
      ),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Timed>(ORACLE, {
  starts: { "no group": null },
  actions: Object.fromEntries(
    EVERY_GROUP.map((group) => [JSON.stringify(group), group]),
  ),
  history: ({ actions }) => ({ groups: actions }),
  admissible: ({ actions }) => actions.length <= 1,
  state: null,
});
