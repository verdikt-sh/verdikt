import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  FLOW_TASK,
  type FlowSeen,
  type FlowWorld,
  nextStep,
  someOf,
  stepStartScenario,
  storedRunsOf,
} from "@repo/core/test-utils/flow-step-start-scenarios";
import { ENDED } from "@repo/core/test-utils/port-orders";
import type {
  Sabotage,
  ServiceLaw,
  ServiceScenario,
} from "@repo/core/test-utils/service-player";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { vi } from "vitest";

export interface Landing {
  name: string;
  land: (world: FlowWorld) => Promise<unknown>;
}

async function onRun(
  world: FlowWorld,
  move: (control: FlowRunControlService, runId: string) => Promise<unknown>,
): Promise<void> {
  const [run] = await storedRunsOf(world);
  await move(world.bed.module.get(FlowRunControlService), run?.id ?? "");
}

export const LANDINGS = {
  stop: {
    name: "the flow is stopped",
    land: (world) => onRun(world, (control, runId) => control.stop(runId)),
  },
  pause: {
    name: "the run is paused",
    land: (world) => onRun(world, (control, runId) => control.pause(runId)),
  },
  skip: {
    name: "a Skip of the step before lands",
    land: (world) =>
      onRun(world, (control, runId) => control.skip({ runId, seq: 0 })),
  },
  end: {
    name: "the session of the step before ends",
    land: ({ bed }) =>
      bed.module.get(SessionService).turn(firstSessionOf(FLOW_TASK).id, "off"),
  },
  again: { name: "Next step is asked twice", land: nextStep },
} satisfies Readonly<Record<string, Landing>>;

export const LANDING_LAWS: readonly ServiceLaw<FlowSeen>[] = [
  {
    id: "the-next-step-starts-once",
    statement:
      "however the two overlap, the step below starts at most once, in a session that exists, and each step run before it has ended",
    authority:
      'ADR-0202: "A hand-over ends the step run in `success` and starts the next one `running` in the same save"; ADR-0175: "a step advances only from the step it names"',
    offence: ({ atOnce }) =>
      someOf(
        atOnce.filter(
          ({ steps }) =>
            steps.length > 2 ||
            steps.slice(0, -1).some(({ status }) => status !== "success") ||
            steps.some(({ hasSession, exists }) => hasSession && !exists),
        ),
      ),
  },
  {
    id: "every-session-plays-a-step",
    statement: "a hand-over opens one session, the one its step run names",
    authority:
      'ADR-0202: "A hand-over ends the step run in `success` and starts the next one `running` in the same save"; ADR-0175: "a step advances only from the step it names"',
    offence: ({ atOnce, sessions }) => {
      const named = atOnce.flatMap(({ steps }) =>
        steps.filter(({ hasSession }) => hasSession),
      ).length;
      return named === sessions ? null : { named, sessions };
    },
  },
  {
    id: "a-stopped-run-plays-nothing",
    statement: "once a flow is stopped, its run is canceled with its last step",
    authority: 'ADR-0216: "Stop cancels the unfinished step runs"',
    offence: ({ atOnce, outcomes }) =>
      outcomes.stop === ENDED
        ? someOf(
            atOnce.filter(
              ({ status, steps }) =>
                status !== "canceled" ||
                steps.some((step) => step.status === "running"),
            ),
          )
        : null,
  },
  {
    id: "a-pause-is-not-lost",
    statement: "a run the user paused is paused, whatever started meanwhile",
    authority:
      'flow GLOSSARY "Paused": "no next step starts until it is resumed"',
    offence: ({ atOnce, outcomes }) =>
      outcomes.pause === ENDED
        ? someOf(atOnce.filter(({ paused }) => !paused))
        : null,
  },
  {
    id: "a-command-waits-its-turn",
    statement: "neither of the two is refused for the save of the other",
    authority:
      'ADR-0240: "Every save goes through the queue of its run, and the row carries a version that a save must follow, or it is refused as stale"',
    offence: ({ outcomes }) =>
      someOf(
        Object.entries(outcomes).filter(([, outcome]) => outcome !== ENDED),
      ),
  },
  {
    id: "the-run-says-what-its-step-does",
    statement:
      "the run is running, waiting or canceled as its last step is, and waits on one that failed",
    authority:
      'ADR-0202: "A run is `running` when its current step starts"; ADR-0216: "Stop ends it, canceled"; ADR-0240: "A step still running fails, and the run waits on a failed stop"',
    offence: ({ atOnce }) =>
      someOf(
        atOnce.filter(({ status, steps }) => {
          const last = steps.at(-1)?.status;
          return (
            last !== status &&
            !(status === "waiting" && (last === "success" || last === "failed"))
          );
        }),
      ),
  },
];

const NO_QUEUE: Sabotage<FlowWorld> = {
  name: "no turns between the commands of a run",
  mode: "orders",
  laws: LANDING_LAWS.map(({ id }) => id),
  apply: ({ bed }) => {
    vi.spyOn(bed.module.get(FlowRunQueueService), "queued").mockImplementation(
      (_runId, work) => work(),
    );
  },
};

export function landingScenario(
  landing: keyof typeof LANDINGS,
): ServiceScenario<FlowWorld, FlowSeen> {
  const { name, land } = LANDINGS[landing];
  return {
    ...stepStartScenario("skill"),
    name: `${name} while the next step starts`,
    laws: LANDING_LAWS,
    limits:
      "Two skill steps of one flow, on SQLite in one process; git, the disks and Claude Code are the fakes, and no claude is live.",
    modes: ["orders"],
    operations: { next: nextStep, [landing]: land },
    sabotages: landing === "end" || landing === "skip" ? [] : [NO_QUEUE],
  };
}
