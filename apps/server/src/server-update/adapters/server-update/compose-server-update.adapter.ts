import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";

import type {
  UpdateRefusal,
  UpdateRun,
} from "~/server-update/domain/server-update.types";
import type { UpdateVersionVO } from "~/server-update/domain/update-version.vo";
import {
  UPDATE_PATH,
  updaterAnswerSchema,
  updaterRefusalSchema,
} from "~/updater/updater-protocol";

import type { ServerUpdatePort } from "./server-update.port";

const CALL_TIMEOUT_MS = 10_000;
const FIRST_SERVER_ERROR = 500;

export interface ComposeServerUpdateOptions {
  updaterOrigin: string;
  secret: string;
  logger: Pick<LoggerPort, "warn">;
  timeoutMs?: number;
}

export class ComposeServerUpdateAdapter implements ServerUpdatePort {
  public readonly way = "compose";

  public constructor(private readonly options: ComposeServerUpdateOptions) {}

  public async start(version: UpdateVersionVO): Promise<UpdateRefusal | null> {
    try {
      const response = await fetch(this.url(), {
        ...this.request(),
        method: "POST",
        body: JSON.stringify({ version: version.toString() }),
      });
      if (response.ok) {
        return null;
      }
      if (response.status >= FIRST_SERVER_ERROR) {
        throw new Error(`the updater answered ${String(response.status)}`);
      }
      const { refusal } = updaterRefusalSchema.parse(await response.json());
      return refusal;
    } catch (error) {
      this.options.logger.warn("the updater did not take the update", {
        err: error,
      });
      return "host-unreachable";
    }
  }

  public async read(): Promise<UpdateRun | null> {
    const response = await fetch(this.url(), this.request());
    if (!response.ok) {
      throw new Error(`the updater answered ${String(response.status)}`);
    }
    const { run } = updaterAnswerSchema.parse(await response.json());
    return run === null ? null : { ...run, startedAt: new Date(run.startedAt) };
  }

  private url(): string {
    return `${this.options.updaterOrigin}${UPDATE_PATH}`;
  }

  private request(): RequestInit {
    return {
      headers: {
        authorization: `Bearer ${this.options.secret}`,
        "content-type": "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(this.options.timeoutMs ?? CALL_TIMEOUT_MS),
    };
  }
}
