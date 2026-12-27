import { Injectable } from "@nestjs/common";
import type { GivenValues } from "@repo/core/modules/flow/domain/flow/tool-step.types";
import type {
  ToolCallEnd,
  ToolCallStatus,
  ToolGiven,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";

export interface ToolStepEnd {
  status: "success" | "failed" | "error";
  outputs: Record<string, string>;
  failure: string | null;
  stopped: boolean;
}

export interface EndedToolCall extends Omit<ToolCallEnd, "ending"> {
  status: ToolCallStatus;
  ending: ToolCallEnd["ending"] | null;
}

export const STOPPED_STEP: ToolStepEnd = {
  status: "error",
  outputs: {},
  failure: null,
  stopped: true,
};

export function failedStep(failure: string | null): ToolStepEnd {
  return { status: "error", outputs: {}, failure, stopped: false };
}

const NO_REASON = "The tool of this step did not run.";

@Injectable()
export class ToolStepEndDomainService {
  public givenTo(given: GivenValues): ToolGiven {
    if (given.kind === "arguments") {
      return { values: {}, arguments: [...given.values] };
    }
    return {
      values: Object.fromEntries(
        Object.entries(given.values).map(([name, value]) => [
          name,
          typeof value === "string" ? [value] : [...value],
        ]),
      ),
      arguments: [],
    };
  }

  public endOf(
    call: EndedToolCall,
    declared: readonly string[] | null,
  ): ToolStepEnd {
    if (call.status === "passed") {
      return this.passed(call, declared);
    }
    if (call.ending === "stopped") {
      return STOPPED_STEP;
    }
    if (call.ending === "code" && (call.exitCode ?? 0) !== 0) {
      return { ...failedStep(null), status: "failed" };
    }
    return failedStep(call.failure ?? NO_REASON);
  }

  private passed(
    { outputs }: EndedToolCall,
    declared: readonly string[] | null,
  ): ToolStepEnd {
    const read = (outputs ?? []).filter(({ name, isCut }) =>
      declared === null ? !isCut : declared.includes(name),
    );
    const cut = read.find(({ isCut }) => isCut);
    if (cut !== undefined) {
      return failedStep(
        `Its output ${cut.name} is longer than 64 KiB, too long for a later step to read.`,
      );
    }
    return {
      ...failedStep(null),
      status: "success",
      outputs: Object.fromEntries(
        read.flatMap(({ name, value }) =>
          value === null ? [] : [[name, value]],
        ),
      ),
    };
  }
}
