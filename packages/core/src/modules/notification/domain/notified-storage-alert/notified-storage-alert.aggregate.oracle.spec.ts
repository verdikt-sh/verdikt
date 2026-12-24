import { NotifiedStorageAlertAggregate } from "@repo/core/modules/notification/domain/notified-storage-alert/notified-storage-alert.aggregate";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Alert {
  orgId: string;
  subject: string;
  since: number;
}

interface History {
  alerts: readonly Alert[];
}

const ORGANISATIONS = [
  "0190a3c2-7b1e-7c00-c000-000000000001",
  "0190a3c2-7b1e-7c00-c000-000000000002",
];
const SUBJECTS = ["comments", "documents", "member:load"];
const SINCE = [0, Date.UTC(2026, 11, 1, 9)];

const EVERY_ALERT: Alert[] = ORGANISATIONS.flatMap((orgId) =>
  SUBJECTS.flatMap((subject) =>
    SINCE.map((since) => ({ orgId, subject, since })),
  ),
);

function isSameKind(one: Alert, other: Alert): boolean {
  return one.orgId === other.orgId && one.subject === other.subject;
}

function lastOfEach(alerts: readonly Alert[]): Alert[] {
  return alerts.filter(
    (alert, index) =>
      !alerts.slice(index + 1).some((later) => isSameKind(alert, later)),
  );
}

function model({ alerts }: History): Observation[] {
  return [
    { checkpoint: "kept", value: lastOfEach(alerts) },
    ...alerts.map(({ orgId, subject }) => ({
      checkpoint: "read back",
      value: { orgId, subject },
    })),
  ];
}

type IdOf = (alert: NotifiedStorageAlertAggregate) => string;

function driverWith(idOf: IdOf): Driver<History> {
  return ({ alerts }, observe) => {
    const kept = new Map<string, NotifiedStorageAlertAggregate>();
    const held = alerts.map(({ since, ...alert }) =>
      NotifiedStorageAlertAggregate.of({ ...alert, since: new Date(since) }),
    );
    for (const alert of held) {
      kept.delete(idOf(alert));
      kept.set(idOf(alert), alert);
    }
    observe(
      "kept",
      [...kept.values()].map(({ orgId, subject, since }) => ({
        orgId,
        subject,
        since: since.getTime(),
      })),
    );
    for (const alert of held) {
      observe("read back", NotifiedStorageAlertAggregate.keyOf(idOf(alert)));
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "notified storage alert",
  owns: [
    "packages/core/src/modules/notification/domain/notified-storage-alert/notified-storage-alert.aggregate.ts",
  ],
  laws: [
    {
      id: "the-last-of-one-organisation-and-subject",
      statement:
        "one alert is kept per organisation and subject, the last one, and its id gives both back",
      authority:
        'notification GLOSSARY "Notified storage alert": "The last **Storage alert** of one organisation and one subject this device already took into account for its notifications, so one that stays open is told once"',
    },
  ],
  limits:
    "The id alone, with no colon in an organisation's: which alert is told, and when, is the storage notification service's.",
  checkpoints: {
    kept: "the-last-of-one-organisation-and-subject",
    "read back": "the-last-of-one-organisation-and-subject",
  },
  histories: fc.record({
    alerts: fc.array(fc.constantFrom(...EVERY_ALERT), {
      minLength: 1,
      maxLength: 8,
    }),
  }),
  constructed: { "every chosen alert": { alerts: EVERY_ALERT } },
  model,
  driver: driverWith(({ id }) => id),
  reach: {
    states: ["replaced", "each its own"],
    classify: ({ alerts }) => [
      lastOfEach(alerts).length < alerts.length ? "replaced" : "each its own",
    ],
  },
  calibrations: [
    {
      name: "one alert per organisation",
      laws: ["the-last-of-one-organisation-and-subject"],
      driver: driverWith(({ orgId }) => orgId),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Alert>(ORACLE, {
  starts: { "no alert": null },
  actions: Object.fromEntries(
    EVERY_ALERT.map((alert) => [JSON.stringify(alert), alert]),
  ),
  history: ({ actions }) => ({ alerts: actions }),
  admissible: ({ actions }) => actions.length <= 3,
  state: null,
});
