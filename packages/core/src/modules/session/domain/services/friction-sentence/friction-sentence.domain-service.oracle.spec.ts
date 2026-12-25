import {
  type FrictionReport,
  FrictionSentenceDomainService,
  type FrictionSentenceReading,
} from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Reports {
  text: string;
  count: number;
  after: number;
}

interface History {
  reports: Reports[];
}

const HOUR = 3_600_000;
const FIRST_INSTANT = 1_700_000_000_000;
const MAX_REPORTS = 12;

const LAWS: Law[] = [
  {
    id: "one-short-sentence",
    statement:
      "a friction is taken without the spaces around it, and refused as invalid when empty or over 1000 characters",
    authority:
      'ADR-0182: "refuses an empty one or one over 1000 characters (400)"; session GLOSSARY: "FrictionSentenceDomainService trims it"',
  },
  {
    id: "twenty-an-hour",
    statement:
      "the 21st friction taken within a rolling hour is refused as too many, a refused one never counts, and one exactly an hour old no longer does",
    authority:
      'ADR-0182: "at most 20 frictions in a rolling hour: the 21st gets 429"; friction-sentence.domain-service.spec "takes it once the oldest is an hour old"',
  },
  {
    id: "says-why",
    statement: "a refusal says why in words, and a friction taken says nothing",
    authority:
      'session GLOSSARY: "with a message the command prints (400), and a 21st friction [...] with a message to report it later (429)"',
  },
];

interface Model {
  now: number;
  taken: number[];
}

type Outcome = "taken" | "invalid" | "too-many";

function outcomeOf(text: string, { taken, now }: Model): Outcome {
  const { length } = text.trim();
  if (length === 0 || length > 1000) return "invalid";
  return taken.filter((at) => now - at < HOUR).length >= 20
    ? "too-many"
    : "taken";
}

function agesOf({ taken, now }: Model): number[] {
  return taken.map((at) => now - at).filter((age) => age < HOUR);
}

function simulate({ reports }: History): {
  observations: Observation[];
  states: string[];
  model: Model;
} {
  const model: Model = { now: FIRST_INSTANT, taken: [] };
  const states: string[] = [];
  const observations: Observation[] = [];
  for (const { text, count, after } of reports) {
    model.now += after;
    for (let index = 0; index < count; index += 1) {
      const hasOneAnHourOld = model.taken.some((at) => model.now - at === HOUR);
      const outcome = outcomeOf(text, model);
      states.push(outcome);
      if (outcome === "taken") {
        if (hasOneAnHourOld) states.push("taken as one turns an hour old");
        model.taken.push(model.now);
      }
      const checkpoint = outcome === "too-many" ? "limit" : "sentence";
      observations.push(
        {
          checkpoint,
          value: {
            sentence: outcome === "taken" ? text.trim() : null,
            reason: outcome === "taken" ? null : outcome,
          },
        },
        { checkpoint: "explained", value: outcome !== "taken" },
        { checkpoint: "counted", value: agesOf(model) },
      );
    }
  }
  return { observations, states, model };
}

type Read = (report: FrictionReport) => FrictionSentenceReading;

function driverWith(read: Read): Driver<History> {
  return ({ reports }, observe) => {
    let now = FIRST_INSTANT;
    let earlier: Date[] = [];
    for (const { text, count, after } of reports) {
      now += after;
      for (let index = 0; index < count; index += 1) {
        const reading = read({ text, earlier, now: new Date(now) });
        const reason = reading.refusal === null ? null : reading.reason;
        if (reading.refusal === null) ({ earlier } = reading);
        observe(reason === "too-many" ? "limit" : "sentence", {
          sentence: reading.sentence,
          reason,
        });
        observe("explained", (reading.refusal ?? "") !== "");
        observe(
          "counted",
          earlier.map((at) => now - at.getTime()).filter((age) => age < HOUR),
        );
      }
    }
  };
}

const rule = new FrictionSentenceDomainService();

function readsWithoutTrim(report: FrictionReport): FrictionSentenceReading {
  const reading = rule.read(report);
  return reading.refusal === null
    ? { ...reading, sentence: report.text }
    : reading;
}

function readsTwentyOne({
  text,
  earlier,
  now,
}: FrictionReport): FrictionSentenceReading {
  const reading = rule.read({ text, earlier: earlier.slice(-19), now });
  return reading.refusal === null
    ? { ...reading, earlier: [...earlier, now] }
    : reading;
}

function readsSilently(report: FrictionReport): FrictionSentenceReading {
  const reading = rule.read(report);
  return reading.refusal === null ? reading : { ...reading, refusal: "" };
}

const TEXTS = {
  "a sentence": "The test command ignores its filter",
  "a sentence in spaces": " \n\tThe build is slow \r\n",
  "nothing but spaces": " \n\t ",
  nothing: "",
  "the longest sentence": "a".repeat(1000),
  "the longest sentence in spaces": ` ${"é".repeat(1000)} `,
  "one character too many": "a".repeat(1001),
  "the most emoji": "😀".repeat(500),
  "one emoji too many": "😀".repeat(501),
};

const ORACLE: Oracle<History> = {
  name: "friction sentence",
  owns: [
    "packages/core/src/modules/session/domain/services/friction-sentence/friction-sentence.domain-service.ts",
  ],
  laws: LAWS,
  limits:
    "Time only moves forward. A character is a UTF-16 unit, as the server counts it. The wording of a refusal is left to the specs.",
  checkpoints: {
    sentence: "one-short-sentence",
    limit: "twenty-an-hour",
    counted: "twenty-an-hour",
    explained: "says-why",
  },
  histories: fc.record({
    reports: fc.array(
      fc.record({
        text: fc.oneof(
          { weight: 3, arbitrary: fc.constant(TEXTS["a sentence"]) },
          { weight: 1, arbitrary: fc.constantFrom(...Object.values(TEXTS)) },
          { weight: 1, arbitrary: fc.string({ unit: "binary" }) },
        ),
        count: fc.constantFrom(1, 2, 9, 19, 20, 21),
        after: fc.oneof(
          fc.constantFrom(0, 1, HOUR / 2, HOUR - 1, HOUR, HOUR + 1),
          fc.nat(HOUR),
        ),
      }),
      { maxLength: MAX_REPORTS },
    ),
  }),
  constructed: {
    "every chosen sentence": {
      reports: Object.values(TEXTS).map((text) => ({
        text,
        count: 1,
        after: 1,
      })),
    },
    "twenty in an hour, refused ones between, then the first turns an hour old":
      {
        reports: [
          { text: "First", count: 1, after: 0 },
          { text: "", count: 25, after: 1 },
          { text: "Others", count: 19, after: 1 },
          { text: "Too many", count: 2, after: HOUR - 3 },
          { text: "Taken, then too many", count: 2, after: 1 },
        ],
      },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((report) => rule.read(report)),
  reach: {
    states: ["taken", "invalid", "too-many", "taken as one turns an hour old"],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a sentence kept with its spaces",
      laws: ["one-short-sentence"],
      driver: driverWith(readsWithoutTrim),
    },
    {
      name: "a rule that never counts to twenty",
      laws: ["twenty-an-hour"],
      driver: driverWith(readsTwentyOne),
    },
    {
      name: "a refusal without a word",
      laws: ["says-why"],
      driver: driverWith(readsSilently),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Reports>(ORACLE, {
  starts: { "a new session": null },
  actions: {
    "one now": { text: " Slow ", count: 1, after: 0 },
    "nineteen now": { text: "Slow", count: 19, after: 0 },
    "one half an hour later": { text: "Slow", count: 1, after: HOUR / 2 },
    "one just under an hour later": {
      text: "Slow",
      count: 1,
      after: HOUR - 1,
    },
    "one an hour later": { text: "Slow", count: 1, after: HOUR },
    "an empty one": { text: " ", count: 1, after: 0 },
    "one too long": {
      text: TEXTS["one character too many"],
      count: 1,
      after: 0,
    },
  },
  history: ({ actions }) => ({ reports: [...actions] }),
  admissible: null,
  state: {
    model: (history) => agesOf(simulate(history).model),
    observed: (trace) => JSON.stringify(trace.at(-1)?.value ?? []),
  },
});
