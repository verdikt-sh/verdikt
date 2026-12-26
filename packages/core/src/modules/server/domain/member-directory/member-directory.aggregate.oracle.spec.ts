import { MemberDirectoryAggregate } from "@repo/core/modules/server/domain/member-directory/member-directory.aggregate";
import type { NamedMember } from "@repo/core/modules/server/domain/member-directory/member-directory.types";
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

type Listing = Record<string, string>;

interface Refresh {
  listing: Listing;
  at: number;
}

interface History {
  at: number;
  refreshes: Refresh[];
}

const ORG = "org-1";
const IDS = ["member-a", "member-b", "member-c"];
const NAMES = ["Ada", "Zoe"];
const LATEST = 2_000_000;

const LAWS: Law[] = [
  {
    id: "lists-whom-the-server-lists",
    statement:
      "the members are exactly those of the last refresh, under the names it gave them",
    authority:
      'server GLOSSARY "Member directory"; ADR-0105: every member reads the member directory',
  },
  {
    id: "keeps-the-names-of-the-gone",
    statement:
      "a member the server no longer lists stays known under the last name it had",
    authority:
      'server GLOSSARY: "A member the server no longer lists stays in it, so their comments still show their name"',
  },
  {
    id: "announces-only-a-change",
    statement:
      "a refresh says it changed the directory only when who is listed or a name changed",
    authority:
      'server GLOSSARY: "`MemberDirectoryChangedEvent` announces that a refresh [...] changed who is listed or how they are named"',
  },
];

interface Model {
  listed: Listing;
  names: Listing;
  updatedAt: number;
}

function sorted(listing: Listing): [string, string][] {
  return Object.entries(listing).toSorted(([a], [b]) => (a < b ? -1 : 1));
}

function isSame(one: Listing, other: Listing): boolean {
  return JSON.stringify(sorted(one)) === JSON.stringify(sorted(other));
}

function namesOf({ names, listed }: Model): Observation {
  return {
    checkpoint: "names",
    value: {
      all: sorted(names),
      entries: sorted(names).map(([id, name]) => ({
        id,
        name,
        listed: id in listed,
      })),
      each: IDS.map((id) => ({ known: id in names, name: names[id] ?? null })),
    },
  };
}

function simulate({ at, refreshes }: History): {
  observations: Observation[];
  states: string[];
  model: Model;
} {
  let model: Model = { listed: {}, names: {}, updatedAt: at };
  const states: string[] = [];
  const observations: Observation[] = [
    { checkpoint: "listed", value: { orgId: ORG, members: [], at } },
    namesOf(model),
  ];
  for (const refresh of refreshes) {
    const { listing } = refresh;
    const { listed, names } = model;
    const isUnchanged = isSame(listing, listed);
    if (isUnchanged) states.push("nothing changed");
    for (const id of IDS) {
      if (id in listing && !(id in names)) states.push("a member joined");
      if (id in listing && id in names && !(id in listed)) {
        states.push("a member came back");
      }
      if (!(id in listing) && id in listed) states.push("a member left");
      if (id in listing && id in listed && listing[id] !== listed[id]) {
        states.push("a member renamed");
      }
    }
    model = {
      listed: listing,
      names: { ...names, ...listing },
      updatedAt: refresh.at,
    };
    observations.push(
      { checkpoint: "changed", value: !isUnchanged },
      {
        checkpoint: "listed",
        value: { orgId: ORG, members: sorted(listing), at: refresh.at },
      },
      namesOf(model),
    );
  }
  return { observations, states, model };
}

function membersOf(listing: Listing): NamedMember[] {
  return sorted(listing).map(([id, name]) => ({ id, name }));
}

type Open = (at: Date) => MemberDirectoryAggregate;

function driverWith(open: Open): Driver<History> {
  return ({ at, refreshes }, observe) => {
    const directory = open(new Date(at));
    const observeDirectory = (): void => {
      observe("listed", {
        orgId: directory.orgId,
        members: directory.members
          .map(({ id, name }) => [id, name])
          .toSorted(([a], [b]) => ((a ?? "") < (b ?? "") ? -1 : 1)),
        at: directory.updatedAt.getTime(),
      });
      observe("names", {
        all: [...directory.names].toSorted(([a], [b]) => (a < b ? -1 : 1)),
        entries: directory.entries
          .map(({ id, name, listed }) => ({ id, name, listed }))
          .toSorted((a, b) => (a.id < b.id ? -1 : 1)),
        each: IDS.map((id) => ({
          known: directory.knows(id),
          name: directory.nameOf(id),
        })),
      });
    };
    observeDirectory();
    for (const [index, { listing, at: refreshedAt }] of refreshes.entries()) {
      const members = membersOf(listing);
      observe(
        "changed",
        directory.refreshed(
          index % 2 === 0 ? members : members.toReversed(),
          new Date(refreshedAt),
        ),
      );
      observeDirectory();
    }
  };
}

class ForgetsTheGone extends MemberDirectoryAggregate {
  public override refreshed(
    members: readonly NamedMember[],
    at: Date,
  ): boolean {
    const isChanged = super.refreshed(members, at);
    this.props.entries = this.props.entries.filter(({ listed }) => listed);
    return isChanged;
  }
}

class AlwaysAnnounces extends MemberDirectoryAggregate {
  public override refreshed(
    members: readonly NamedMember[],
    at: Date,
  ): boolean {
    super.refreshed(members, at);
    return true;
  }
}

function openAs(
  Directory: typeof ForgetsTheGone | typeof AlwaysAnnounces,
): Open {
  return (at) =>
    new Directory({
      id: ORG,
      props: { entries: [] },
      createdAt: at,
      updatedAt: at,
    });
}

const listing: fc.Arbitrary<Listing> = fc
  .tuple(...IDS.map(() => fc.option(fc.constantFrom(...NAMES))))
  .map((names) =>
    Object.fromEntries(
      names.flatMap((name, index) =>
        name === null ? [] : [[IDS[index] ?? "", name]],
      ),
    ),
  );

const ORACLE: Oracle<History> = {
  name: "member directory",
  owns: [
    "packages/core/src/modules/server/domain/member-directory/member-directory.aggregate.ts",
  ],
  laws: LAWS,
  limits:
    "The directory is kept in memory, and the members come in the order of their ids or in the reverse one, by turns.",
  checkpoints: {
    listed: "lists-whom-the-server-lists",
    names: "keeps-the-names-of-the-gone",
    changed: "announces-only-a-change",
  },
  histories: fc.record({
    at: fc.nat(LATEST),
    refreshes: fc.array(fc.record({ listing, at: fc.nat(LATEST) }), {
      maxLength: 8,
    }),
  }),
  constructed: {
    "a member who leaves, then comes back under another name": {
      at: 1,
      refreshes: [
        { listing: { "member-a": "Ada", "member-b": "Zoe" }, at: 2 },
        { listing: { "member-b": "Zoe" }, at: 3 },
        { listing: { "member-b": "Zoe" }, at: 4 },
        { listing: { "member-a": "Zoe", "member-b": "Zoe" }, at: 5 },
        { listing: { "member-a": "Ada", "member-b": "Zoe" }, at: 6 },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((at) => MemberDirectoryAggregate.empty(ORG, at)),
  reach: {
    states: [
      "nothing changed",
      "a member joined",
      "a member came back",
      "a member left",
      "a member renamed",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a directory that forgets who left",
      laws: ["keeps-the-names-of-the-gone"],
      driver: driverWith(openAs(ForgetsTheGone)),
    },
    {
      name: "a refresh that always says it changed something",
      laws: ["announces-only-a-change"],
      driver: driverWith(openAs(AlwaysAnnounces)),
    },
  ],
};

oracleSuite(ORACLE);

const FIRST_INSTANT = 1_000_000;

function isInstant(value: number): boolean {
  return value >= FIRST_INSTANT;
}

exhaustiveSuite<History, number, Listing>(ORACLE, {
  starts: { "an empty directory": FIRST_INSTANT },
  actions: {
    nobody: {},
    a: { "member-a": "Ada" },
    "a renamed": { "member-a": "Zoe" },
    b: { "member-b": "Ada" },
    "a and b": { "member-a": "Ada", "member-b": "Ada" },
    "b renamed, and c": { "member-b": "Zoe", "member-c": "Ada" },
  },
  history: ({ start, actions }) => ({
    at: start,
    refreshes: actions.map((one, index) => ({
      listing: one,
      at: start + index + 1,
    })),
  }),
  admissible: null,
  state: {
    model: (history) => ranked(simulate(history).model, isInstant),
    observed: (trace) =>
      ranked(
        trace.slice(-2).map(({ value }) => value),
        isInstant,
      ),
  },
});
