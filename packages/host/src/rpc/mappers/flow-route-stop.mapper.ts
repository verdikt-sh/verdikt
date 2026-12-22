import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";
import type {
  AnswerStop,
  FailedStop,
  LimitStop,
  NeedsStop,
  PausedStop,
  RunStop,
} from "@repo/sdk";

type StopDto<K> = Extract<NonNullable<FlowRunResponseDto["stop"]>, { kind: K }>;

export function toRouteStop(run: Pick<FlowRunResponseDto, "stop">): RunStop {
  return {
    stop:
      run.stop === null
        ? null
        : run.stop.kind === "answer"
          ? toAnswerStop(run.stop)
          : run.stop.kind === "limit"
            ? toLimitStop(run.stop)
            : run.stop.kind === "needs"
              ? toNeedsStop(run.stop)
              : run.stop.kind === "failed"
                ? toFailedStop()
                : toPausedStop(),
  };
}

function toAnswerStop(stop: StopDto<"answer">): AnswerStop {
  return { kind: "answer", answer: stop.answer };
}

function toLimitStop(stop: StopDto<"limit">): LimitStop {
  return { kind: "limit", max: stop.max, target: stop.target };
}

function toFailedStop(): FailedStop {
  return { kind: "failed" };
}

function toNeedsStop(stop: StopDto<"needs">): NeedsStop {
  return { kind: "needs", steps: [...stop.steps] };
}

function toPausedStop(): PausedStop {
  return { kind: "paused" };
}
