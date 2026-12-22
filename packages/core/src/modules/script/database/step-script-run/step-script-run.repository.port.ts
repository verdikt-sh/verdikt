import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { StepScriptRunAggregate } from "@repo/core/modules/script/domain/step-script-run/step-script-run.aggregate";

export const STEP_SCRIPT_RUN_REPOSITORY = Symbol("STEP_SCRIPT_RUN_REPOSITORY");

export interface StepScriptRunRepositoryPort extends RepositoryPort<StepScriptRunAggregate> {
  findRunning(): Promise<StepScriptRunAggregate[]>;
  ofRun(runId: string): Promise<StepScriptRunAggregate[]>;
  lastOf(input: {
    runId: string;
    seq: number;
  }): Promise<StepScriptRunAggregate | null>;
}
