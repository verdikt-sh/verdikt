import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { ScriptLog } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";

export const SCRIPT_PROGRESS_MS = 1000;

export interface ScriptKeeper {
  progressed: (log: ScriptLog) => Promise<void>;
  stillRuns: () => Promise<void>;
  interrupted: (log: ScriptLog) => Promise<void>;
}

interface KeptScript {
  keeper: ScriptKeeper;
  timer: NodeJS.Timeout;
  kept: number;
  saving: Promise<void>;
}

@Injectable()
export class ScriptProgressService implements OnModuleDestroy {
  private readonly logger: LoggerPort;
  private readonly scripts = new Map<string, KeptScript>();
  private quitting = false;

  public constructor(
    private readonly watch: ScriptWatchService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "script" });
  }

  public async onModuleDestroy(): Promise<void> {
    this.quitting = true;
    await Promise.all(
      [...this.scripts].map(async ([key, { keeper }]) => {
        await this.forget(key);
        await this.logged(key, keeper.interrupted(this.watch.close(key)));
      }),
    );
  }

  public isQuitting(): boolean {
    return this.quitting;
  }

  public keep(key: string, keeper: ScriptKeeper): void {
    const timer = setInterval(() => {
      this.tick(key);
    }, SCRIPT_PROGRESS_MS);
    timer.unref();
    this.scripts.set(key, {
      keeper,
      timer,
      kept: 0,
      saving: Promise.resolve(),
    });
  }

  public async forget(key: string): Promise<void> {
    const script = this.scripts.get(key);
    if (script === undefined) {
      return;
    }
    clearInterval(script.timer);
    this.scripts.delete(key);
    await script.saving;
  }

  private tick(key: string): void {
    const script = this.scripts.get(key);
    const live = this.watch.logSoFar(key);
    if (script === undefined || live === null) {
      return;
    }
    const log = live.next > script.kept ? live.log : null;
    script.kept = live.next;
    script.saving = script.saving.then(() =>
      this.logged(
        key,
        log === null
          ? script.keeper.stillRuns()
          : script.keeper.progressed(log),
      ),
    );
  }

  private async logged(key: string, saving: Promise<void>): Promise<void> {
    try {
      await saving;
    } catch (error) {
      this.logger.error("the log of a running script could not be kept", {
        key,
        err: error,
      });
    }
  }
}
