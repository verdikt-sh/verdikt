import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { ChooseVersionInput } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { OpenVersionChoice } from "@repo/core/modules/flow/domain/flow/merge.types";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";

export interface VersionChoice extends ChooseVersionInput {
  runId: string;
}

export type VersionWritten = "written" | "edited" | "failed";

export type VersionChoiceOutcome = "chosen" | "edited" | "refused" | "failed";

@Injectable()
export class FlowMergeChoiceService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly queue: FlowRunQueueService,
    private readonly notice: FlowRunNoticeService,
    private readonly clock: ClockService,
  ) {}

  public chosen(
    { runId, ...asked }: VersionChoice,
    write: (choice: OpenVersionChoice) => Promise<VersionWritten>,
  ): Promise<VersionChoiceOutcome> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      const choice = run?.openChoiceAt(asked) ?? null;
      if (run === null || choice === null) {
        return "refused";
      }
      const written = await write(choice);
      if (written === "failed") {
        return "failed";
      }
      const { seq } = asked;
      const at = this.clock.now();
      const isDone =
        written === "written" && run.versionChosen({ ...asked, at });
      if (written === "edited") {
        run.choiceFoundEdited({ ...asked, at });
      }
      await this.runs.save(run);
      if (isDone) {
        this.notice.askClosed(run, seq);
      }
      this.notice.runChanged(run);
      return written === "edited" ? "edited" : "chosen";
    });
  }
}
