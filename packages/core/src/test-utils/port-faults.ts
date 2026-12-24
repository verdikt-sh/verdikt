import type {
  PortCall,
  PortCalls,
  Verdict,
} from "@repo/core/test-utils/port-calls";
import {
  type Operations,
  outcomeOf,
  type PlayedOperations,
  pumped,
  quiet,
  RUNNING,
  type Step,
} from "@repo/core/test-utils/port-orders";

export interface Failure {
  name: string;
  verdict: Verdict;
}

export type FailuresOf = (name: string) => readonly Failure[];

export const HOST_STOPS = "the host stops";

export interface DecreedAnswer {
  call: string;
  value: unknown;
}

export interface PlayedFaults extends PlayedOperations {
  stopped: boolean;
  answers: readonly DecreedAnswer[];
}

export interface FaultsInput {
  operations: Operations;
  plan: readonly string[];
  failures: FailuresOf;
  stops: boolean;
}

const RUN: Verdict = { kind: "run" };

function keyOf(call: PortCall, failure: string): string {
  return `${String(call.number)} ${call.operation}>${call.name}: ${failure}`;
}

export async function playFaults(
  ports: PortCalls,
  { operations, plan, failures, stops }: FaultsInput,
): Promise<PlayedFaults> {
  const met = new Set<string>();
  const steps: Step[] = [];
  const answers: DecreedAnswer[] = [];
  const outcomes: Record<string, string> = {};
  ports.control((call) => {
    const possible = failures(call.name).map(({ name, verdict }) => ({
      key: keyOf(call, name),
      verdict,
    }));
    const stop = keyOf(call, HOST_STOPS);
    const options = [
      ...possible.map(({ key }) => key),
      ...(stops ? [stop] : []),
    ];
    const asked = options.find((option) => plan.includes(option)) ?? null;
    if (asked !== null) met.add(asked);
    steps.push({
      operation: call.operation,
      call: asked ?? keyOf(call, "runs"),
      options,
      statements: call.statements,
    });
    if (asked === stop) ports.stop();
    const verdict = possible.find(({ key }) => key === asked)?.verdict ?? RUN;
    if (verdict.kind === "answer") {
      answers.push({ call: call.name, value: verdict.value });
    }
    return verdict;
  });
  let ending: PlayedOperations["ending"] = "ended";
  for (const [name, work] of Object.entries(operations)) {
    if (ports.isStopped) break;
    outcomes[name] = RUNNING;
    const done = await pumped(ports.inOperation(name, () => outcomeOf(work)));
    if (done === null) {
      ending = "never ended";
      break;
    }
    outcomes[name] = done.value;
  }
  await quiet(() => steps.length);
  ports.release();
  if (met.size !== plan.length) ending = "not repeatable";
  return { ending, steps, outcomes, stopped: ports.isStopped, answers };
}

export function faultsAfter(
  steps: readonly Step[],
  plan: readonly string[],
): string[] {
  const last = Math.max(0, ...plan.map((entry) => Number.parseInt(entry, 10)));
  return steps.slice(last).flatMap(({ options }) => [...options]);
}
