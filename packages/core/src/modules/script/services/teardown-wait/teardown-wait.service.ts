import { setTimeout as delay } from "node:timers/promises";

import { Inject, Injectable } from "@nestjs/common";
import { scriptRunIdOf } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptRunnerService } from "@repo/core/modules/script/services/script-runner/script-runner.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import {
  TEARDOWN_TIMINGS,
  type TeardownTimings,
} from "@repo/core/modules/script/services/teardown-wait/teardown-wait.config";

export type TeardownEnd = "ended" | "stopped" | "interrupted";

@Injectable()
export class TeardownWaitService {
  public constructor(
    private readonly watch: ScriptWatchService,
    private readonly runner: ScriptRunnerService,
    @Inject(TEARDOWN_TIMINGS) private readonly timings: TeardownTimings,
  ) {}

  public async ended(
    taskId: string,
    { signal }: { signal: AbortSignal },
  ): Promise<TeardownEnd> {
    const over = new AbortController();
    const end = await Promise.race([
      this.watch
        .settled(scriptRunIdOf(taskId, "teardown"))
        .then((): TeardownEnd => "ended"),
      delay<TeardownEnd>(this.timings.teardownMs, "stopped", {
        signal: AbortSignal.any([over.signal, signal]),
      }).catch((): TeardownEnd => "interrupted"),
    ]);
    over.abort();
    if (end === "stopped") {
      await this.runner.stop(taskId);
    }
    return end;
  }
}
