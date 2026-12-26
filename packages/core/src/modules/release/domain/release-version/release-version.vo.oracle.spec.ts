import { ReleaseVersionVO } from "@repo/core/modules/release/domain/release-version/release-version.vo";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Tag {
  prefix: "" | "v";
  core: [number, number, number];
  preRelease: string[];
  build: string[];
}

interface History {
  mine: Tag;
  theirs: Tag;
}

const LAWS: Law[] = [
  {
    id: "writes-the-version-of-its-tag",
    statement:
      "a tag reads as its version, written without its v and without its build metadata",
    authority:
      'release GLOSSARY "Release version": "The version a release\'s tag gives"; release-version.vo.spec.ts "writes the version without the tag\'s v"',
  },
  {
    id: "orders-as-semver-does",
    statement:
      "versions compare by core numbers, then a pre-release is below its release, then identifier by identifier: numbers as numbers, below any text, text in ASCII order, and the longer list above its prefix; build metadata does not count",
    authority:
      'release GLOSSARY "Release version": "ordered as semver orders it", the precedence of semver.org 2.0.0, item 11',
  },
];

const LIMITS =
  "Numbers stay within the integers JavaScript holds exactly, and numeric identifiers carry no leading zero, as semver requires; how a tag that breaks these rules reads is not settled.";

const number = fc.oneof(
  fc.integer({ min: 0, max: 12 }),
  fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
);

const text = fc
  .oneof(
    fc.constantFrom(
      "alpha",
      "beta",
      "rc",
      "Beta",
      "1a",
      "a1",
      "-",
      "-1",
      "x-2",
    ),
    fc.stringMatching(/^[0-9A-Za-z-]{1,4}$/u),
  )
  .filter((identifier) => !/^\d+$/u.test(identifier));

const identifiers = fc.array(fc.oneof(number.map(String), text), {
  maxLength: 4,
});

const tag: fc.Arbitrary<Tag> = fc.record({
  prefix: fc.constantFrom("" as const, "v" as const),
  core: fc.tuple(number, number, number),
  preRelease: identifiers,
  build: fc.array(fc.stringMatching(/^[0-9A-Za-z-]{1,4}$/u), { maxLength: 2 }),
});

const histories: fc.Arbitrary<History> = fc.oneof(
  fc.record({ mine: tag, theirs: tag }),
  fc.record({ mine: tag, theirs: tag }).map(({ mine, theirs }) => ({
    mine,
    theirs: { ...theirs, core: mine.core },
  })),
  fc
    .record({ mine: tag, more: identifiers, build: tag })
    .map(({ mine, more, build }) => ({
      mine,
      theirs: {
        ...mine,
        build: build.build,
        preRelease: [...mine.preRelease, ...more],
      },
    })),
);

function versionOf({ core, preRelease }: Tag): string {
  const numbers = core.join(".");
  return preRelease.length === 0
    ? numbers
    : `${numbers}-${preRelease.join(".")}`;
}

function textOf(written: Tag): string {
  const build = written.build.length === 0 ? "" : `+${written.build.join(".")}`;
  return `${written.prefix}${versionOf(written)}${build}`;
}

type Rule =
  | "core"
  | "release above its pre-release"
  | "numbers"
  | "text above numbers"
  | "text"
  | "longer list"
  | "equal";

interface Verdict {
  order: number;
  rule: Rule;
}

function isNumber(identifier: string): boolean {
  return /^\d+$/u.test(identifier);
}

function identifierVerdict(mine: string, theirs: string): Verdict {
  if (isNumber(mine) && isNumber(theirs)) {
    return { order: Math.sign(Number(mine) - Number(theirs)), rule: "numbers" };
  }
  if (isNumber(mine) || isNumber(theirs)) {
    return { order: isNumber(mine) ? -1 : 1, rule: "text above numbers" };
  }
  return {
    order: Buffer.compare(Buffer.from(mine), Buffer.from(theirs)),
    rule: "text",
  };
}

function verdictOf({ mine, theirs }: History): Verdict {
  for (const [index, part] of mine.core.entries()) {
    const other = theirs.core[index] ?? 0;
    if (part !== other) return { order: part > other ? 1 : -1, rule: "core" };
  }
  if (mine.preRelease.length === 0 || theirs.preRelease.length === 0) {
    const order =
      Number(mine.preRelease.length === 0) -
      Number(theirs.preRelease.length === 0);
    return {
      order,
      rule: order === 0 ? "equal" : "release above its pre-release",
    };
  }
  for (const [index, identifier] of mine.preRelease.entries()) {
    const other = theirs.preRelease[index];
    if (other === undefined) return { order: 1, rule: "longer list" };
    const verdict = identifierVerdict(identifier, other);
    if (verdict.order !== 0) return verdict;
  }
  return mine.preRelease.length === theirs.preRelease.length
    ? { order: 0, rule: "equal" }
    : { order: -1, rule: "longer list" };
}

function model(history: History): Observation[] {
  const { order } = verdictOf(history);
  return [
    { checkpoint: "written", value: versionOf(history.mine) },
    { checkpoint: "above", value: order > 0 },
    { checkpoint: "below", value: order < 0 },
  ];
}

interface Comparable {
  written: string;
  isAbove: (other: string) => boolean;
}

function parsed(version: string): ReleaseVersionVO {
  const found = ReleaseVersionVO.parse(version);
  if (found === null) throw new Error(`${version} does not parse`);
  return found;
}

function driverWith(read: (version: string) => Comparable): Driver<History> {
  return (history, observe) => {
    const mine = textOf(history.mine);
    const theirs = textOf(history.theirs);
    observe("written", read(mine).written);
    observe("above", read(mine).isAbove(theirs));
    observe("below", read(theirs).isAbove(mine));
  };
}

function readVersion(version: string): Comparable {
  const mine = parsed(version);
  return {
    written: mine.toString(),
    isAbove: (other) => mine.isAbove(parsed(other)),
  };
}

function withoutPreRelease(version: string): string {
  return version.replace(/^(v?[\d.]+)-[^+]*/u, "$1");
}

const ORACLE: Oracle<History> = {
  name: "release version",
  owns: [
    "packages/core/src/modules/release/domain/release-version/release-version.vo.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    written: "writes-the-version-of-its-tag",
    above: "orders-as-semver-does",
    below: "orders-as-semver-does",
  },
  histories,
  constructed: {
    "a tenth beta after a ninth": {
      mine: {
        prefix: "v",
        core: [0, 7, 0],
        preRelease: ["beta", "10"],
        build: [],
      },
      theirs: {
        prefix: "v",
        core: [0, 7, 0],
        preRelease: ["beta", "9"],
        build: [],
      },
    },
    "text that starts with a digit is no number": {
      mine: { prefix: "", core: [1, 0, 0], preRelease: ["9"], build: [] },
      theirs: { prefix: "", core: [1, 0, 0], preRelease: ["1a"], build: [] },
    },
  },
  model,
  driver: driverWith(readVersion),
  reach: {
    states: [
      "core",
      "release above its pre-release",
      "numbers",
      "text above numbers",
      "text",
      "longer list",
      "equal",
    ],
    classify: (history) => [verdictOf(history).rule],
  },
  calibrations: [
    {
      name: "a comparison of the versions as text",
      laws: ["orders-as-semver-does"],
      driver: driverWith((version) => ({
        ...readVersion(version),
        isAbove: (other) =>
          parsed(version).toString() > parsed(other).toString(),
      })),
    },
    {
      name: "a comparison that forgets the pre-release",
      laws: ["orders-as-semver-does"],
      driver: driverWith((version) => ({
        ...readVersion(version),
        isAbove: (other) =>
          parsed(withoutPreRelease(version)).isAbove(
            parsed(withoutPreRelease(other)),
          ),
      })),
    },
  ],
};

oracleSuite(ORACLE);

const EVERY_IDENTIFIER = ["0", "2", "10", "a", "ab", "B", "-", "1a"] as const;

type Side = keyof History;

interface Longer {
  side: Side;
  identifier: string;
}

function released(core: Tag["core"], build: string[]): Tag {
  return { prefix: "v", core, preRelease: [], build };
}

function longer(side: Side): [string, Longer][] {
  return EVERY_IDENTIFIER.map((identifier) => [
    `${side} .${identifier}`,
    { side, identifier },
  ]);
}

function identifiersOf(actions: readonly Longer[], side: Side): string[] {
  return actions
    .filter((action) => action.side === side)
    .map(({ identifier }) => identifier);
}

exhaustiveSuite<History, History, Longer>(ORACLE, {
  starts: {
    "one core": {
      mine: released([1, 0, 0], []),
      theirs: { ...released([1, 0, 0], []), prefix: "" },
    },
    "one core, two builds": {
      mine: released([1, 0, 0], ["7"]),
      theirs: released([1, 0, 0], ["a", "2"]),
    },
    "another major": {
      mine: released([10, 0, 0], []),
      theirs: released([9, 9, 9], []),
    },
    "another minor": {
      mine: released([1, 9, 9], []),
      theirs: released([1, 10, 0], []),
    },
    "another patch": {
      mine: released([1, 1, 10], []),
      theirs: released([1, 1, 9], []),
    },
  },
  actions: Object.fromEntries([...longer("mine"), ...longer("theirs")]),
  history: ({ start: { mine, theirs }, actions }) => ({
    mine: { ...mine, preRelease: identifiersOf(actions, "mine") },
    theirs: { ...theirs, preRelease: identifiersOf(actions, "theirs") },
  }),
  admissible: ({ actions }) =>
    actions.every(
      ({ side }, index) =>
        side === "theirs" || actions[index - 1]?.side !== "theirs",
    ),
  state: null,
});
