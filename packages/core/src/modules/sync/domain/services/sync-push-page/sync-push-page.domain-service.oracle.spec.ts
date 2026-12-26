import {
  type SyncPushPage,
  SyncPushPageDomainService,
  type SyncPushPageInput,
} from "@repo/core/modules/sync/domain/services/sync-push-page/sync-push-page.domain-service";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";

interface Row {
  id: string;
  title: string;
}

interface Input {
  small: number;
  firstId: number;
  letter: string;
  missing: number;
  after: number;
}

type History = readonly Input[];

const MOST_ROWS = 100;
const MOST_BYTES = 4_194_304;
const CLIENT_ID = "client-1";
const NAME = "task.save";

const LAWS: Law[] = [
  {
    id: "a-push-stays-within-its-limits",
    statement:
      "a page holds the first rows, in order, as many as fit in 100 mutations whose whole push, ids, names and arguments, stays within 4 MiB",
    authority:
      'ADR-0097: "at most 100 mutations whose whole push, ids, names and arguments, stays within 4 MiB"',
  },
  {
    id: "names-the-row-too-large",
    statement:
      "a page names a row as too large only when that row alone makes a push over 4 MiB, and then holds none",
    authority:
      'ADR-0097, a row too large for a page of its own is dropped; sync-push-page.domain-service.spec "names a row that alone makes a push over 4 MiB, and keeps nothing with it"',
  },
];

const encoder = new TextEncoder();

function bytesOfPush(rows: readonly Row[], firstId: number): number {
  return encoder.encode(
    JSON.stringify({
      clientId: CLIENT_ID,
      mutations: rows.map((args, index) => ({
        id: firstId + index,
        name: NAME,
        args,
      })),
    }),
  ).byteLength;
}

function rowOf(index: number): Row {
  return { id: `row-${index}`, title: "Fix" };
}

const EMPTY: Row = { id: "large", title: "" };

function roomOf({ small, firstId, missing }: Input): number {
  const first = Array.from({ length: small }, (_row, index) => rowOf(index));
  const bytes = bytesOfPush([...first, EMPTY], firstId) + missing;
  return Math.max(0, MOST_BYTES - bytes);
}

function rowsWith(input: Input, title: string): Row[] {
  const { small, after } = input;
  return Array.from({ length: small + 1 + after }, (_row, index) =>
    index === small ? { ...EMPTY, title } : rowOf(index),
  );
}

function rowsOf(input: Input): Row[] {
  const room = roomOf(input);
  const size = encoder.encode(JSON.stringify(input.letter)).byteLength - 2;
  const count = Math.floor(room / size);
  const title = input.letter.repeat(count) + "x".repeat(room - count * size);
  return rowsWith(input, title);
}

function expectedOf(input: Input): { kept: number; tooLarge: string | null } {
  const rows = rowsWith(input, "");
  const room = roomOf(input);
  const bytesOf = (count: number): number =>
    bytesOfPush(rows.slice(0, count), input.firstId) +
    (count > input.small ? room : 0);
  let kept = 0;
  while (
    kept < Math.min(rows.length, MOST_ROWS) &&
    bytesOf(kept + 1) <= MOST_BYTES
  ) {
    kept += 1;
  }
  return { kept, tooLarge: kept === 0 ? (rows[0]?.id ?? null) : null };
}

function observationsOf(input: Input): Observation[] {
  const { kept, tooLarge } = expectedOf(input);
  const name = JSON.stringify(input);
  return [
    {
      checkpoint: `kept ${name}`,
      value: rowsWith(input, "")
        .slice(0, kept)
        .map(({ id }) => id),
    },
    { checkpoint: `too large ${name}`, value: tooLarge },
  ];
}

function stateOf(input: Input): string {
  const { kept, tooLarge } = expectedOf(input);
  if (tooLarge !== null) return "too large alone";
  if (kept === MOST_ROWS) return "cut at 100 rows";
  return kept === rowsWith(input, "").length ? "all kept" : "cut at 4 MiB";
}

type PageOf = (input: SyncPushPageInput<Row>) => SyncPushPage<Row>;

function driverWith(pageOf: PageOf): Driver<History> {
  return (inputs, observe) => {
    for (const input of inputs) {
      const { kept, tooLarge } = pageOf({
        clientId: CLIENT_ID,
        firstId: input.firstId,
        name: NAME,
        rows: rowsOf(input),
      });
      const name = JSON.stringify(input);
      observe(
        `kept ${name}`,
        kept.map(({ id }) => id),
      );
      observe(`too large ${name}`, tooLarge?.id ?? null);
    }
  };
}

const pages = new SyncPushPageDomainService();

const CHOSEN: Input[] = [0, 1, 9].flatMap((small) =>
  [1, 9].flatMap((firstId) =>
    [-1, 0, 1].map((missing) => ({
      small,
      firstId,
      letter: "x",
      missing,
      after: 1,
    })),
  ),
);

const EMOJI: Input = {
  small: 1,
  firstId: 1,
  letter: "é",
  missing: 0,
  after: 1,
};

const ROWS_AT_THE_LIMIT: Input[] = [98, 99, 100].flatMap((small) =>
  [0, 1].map((after) => ({
    small,
    firstId: 1,
    letter: "x",
    missing: 4_100_000,
    after,
  })),
);

const ORACLE: Oracle<History> = {
  name: "sync push page",
  owns: [
    "packages/core/src/modules/sync/domain/services/sync-push-page/sync-push-page.domain-service.ts",
  ],
  laws: LAWS,
  limits:
    "Each input has one row sized to fill the push to the byte, more or less a few. What becomes of a row too large is the sync engine's.",
  checkpoints: {
    "kept *": "a-push-stays-within-its-limits",
    "too large *": "names-the-row-too-large",
  },
  histories: fc
    .record({
      small: fc.nat(12),
      firstId: fc.nat(1200),
      letter: fc.constantFrom("x", "é", "😀", '"', "\n"),
      missing: fc.integer({ min: -20, max: 200 }),
      after: fc.nat(2),
    })
    .map((input) => [input]),
  constructed: {
    "a push full to the byte, one under and one over": [...CHOSEN, EMOJI],
    "around a hundred rows": ROWS_AT_THE_LIMIT,
  },
  model: (inputs) => inputs.flatMap((input) => observationsOf(input)),
  driver: driverWith((input) => pages.pageOf(input)),
  reach: {
    states: ["too large alone", "cut at 100 rows", "all kept", "cut at 4 MiB"],
    classify: (inputs) => inputs.map((input) => stateOf(input)),
  },
  calibrations: [
    {
      name: "a page that counts the arguments alone",
      laws: ["a-push-stays-within-its-limits"],
      driver: driverWith(({ rows, ...input }) => {
        let bytes = 0;
        const kept = rows.slice(0, MOST_ROWS).filter((row) => {
          bytes += encoder.encode(JSON.stringify(row)).byteLength;
          return bytes <= MOST_BYTES;
        });
        return { kept, tooLarge: pages.pageOf({ rows, ...input }).tooLarge };
      }),
    },
    {
      name: "a page that names the row it cut",
      laws: ["names-the-row-too-large"],
      driver: driverWith((input) => {
        const { kept } = pages.pageOf(input);
        return { kept, tooLarge: input.rows[kept.length] ?? null };
      }),
    },
  ],
};

oracleSuite(ORACLE, { runs: 30 });
