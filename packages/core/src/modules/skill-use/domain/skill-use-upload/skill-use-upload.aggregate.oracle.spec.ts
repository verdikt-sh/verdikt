import { SkillUseUploadAggregate } from "@repo/core/modules/skill-use/domain/skill-use-upload/skill-use-upload.aggregate";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { ranked } from "@repo/core/test-utils/oracle-exhaustive";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Advance {
  offset: number;
  at: number;
}

interface History {
  at: number;
  advances: Advance[];
}

const ORG = "org-1";
const LATEST = 2_000_000;

const LAWS: Law[] = [
  {
    id: "starts-at-the-head-of-the-file",
    statement: "an upload starts at the first byte, for its organisation",
    authority:
      'ADR-0181: "The first time a device is connected to an organisation the offset is 0, so the whole file is read once"',
  },
  {
    id: "only-moves-forward",
    statement:
      "the offset is the furthest one reached, dated when it was reached",
    authority:
      'skill-use GLOSSARY "Skill use upload": "How far the device has sent its skill uses [...], which only moves forward"; skill-use-upload.aggregate.spec "moves forward and never back"',
  },
];

function simulate({ at, advances }: History): {
  observations: Observation[];
  states: string[];
} {
  const states: string[] = [];
  const reached: Advance[] = [{ offset: 0, at }];
  const observations: Observation[] = [
    { checkpoint: "started", value: { orgId: ORG, offset: 0, at } },
  ];
  for (const advance of advances) {
    const furthest = Math.max(...reached.map(({ offset }) => offset));
    states.push(
      ["back", "in place", "forward"][
        Math.sign(advance.offset - furthest) + 1
      ] ?? "nowhere",
    );
    reached.push(advance);
    const offset = Math.max(furthest, advance.offset);
    const first = reached.find((one) => one.offset === offset);
    observations.push({
      checkpoint: "advanced",
      value: { orgId: ORG, offset, at: first?.at },
    });
  }
  return { observations, states };
}

type Move = (upload: SkillUseUploadAggregate, advance: Advance) => void;

function driverWith(move: Move): Driver<History> {
  return ({ at, advances }, observe) => {
    const upload = SkillUseUploadAggregate.start({
      orgId: ORG,
      at: new Date(at),
    });
    const observeUpload = (checkpoint: string): void => {
      observe(checkpoint, {
        orgId: upload.orgId,
        offset: upload.offset,
        at: upload.updatedAt.getTime(),
      });
    };
    observeUpload("started");
    for (const advance of advances) {
      move(upload, advance);
      observeUpload("advanced");
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "skill use upload",
  owns: [
    "packages/core/src/modules/skill-use/domain/skill-use-upload/skill-use-upload.aggregate.ts",
  ],
  laws: LAWS,
  limits:
    "Offsets are bytes of the file, from 0. When the server takes a batch is the upload service's.",
  checkpoints: {
    started: "starts-at-the-head-of-the-file",
    advanced: "only-moves-forward",
  },
  histories: fc.record({
    at: fc.nat(LATEST),
    advances: fc.array(fc.record({ offset: fc.nat(6), at: fc.nat(LATEST) }), {
      maxLength: 8,
    }),
  }),
  constructed: {
    "an older batch answered late": {
      at: 1,
      advances: [
        { offset: 120, at: 2 },
        { offset: 80, at: 3 },
        { offset: 120, at: 4 },
        { offset: 121, at: 5 },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((upload, { offset, at }) => {
    upload.advance(offset, new Date(at));
  }),
  reach: {
    states: ["back", "in place", "forward"],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "an upload started again at each batch",
      laws: ["only-moves-forward"],
      driver: ({ at, advances }, observe) =>
        driverWith((upload, { offset, at: movedAt }) => {
          upload.advance(upload.offset + offset, new Date(movedAt));
        })({ at, advances }, observe),
    },
  ],
};

oracleSuite(ORACLE);

const FIRST_INSTANT = 1_000_000;

function isInstant(value: number): boolean {
  return value >= FIRST_INSTANT;
}

exhaustiveSuite<History, number, number>(ORACLE, {
  starts: { "a start": FIRST_INSTANT },
  actions: { "to 0": 0, "to 1": 1, "to 2": 2, "to 120": 120 },
  history: ({ start, actions }) => ({
    at: start,
    advances: actions.map((offset, index) => ({
      offset,
      at: start + index + 1,
    })),
  }),
  admissible: null,
  state: {
    model: (history) =>
      ranked(
        [
          simulate(history).observations.at(-1)?.value,
          history.advances.at(-1)?.at ?? history.at,
        ],
        isInstant,
      ),
    observed: (trace) => ranked(trace.at(-1)?.value, isInstant),
  },
});
