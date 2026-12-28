import type {
  UpdateFailure,
  UpdateRefusal,
  UpdateRun,
} from "~/server-update/domain/server-update.types";
import type { UpdateVersionVO } from "~/server-update/domain/update-version.vo";

import type { ServerUpdatePort } from "./server-update.port";

export class InMemoryServerUpdateAdapter implements ServerUpdatePort {
  public readonly way = "compose";
  public refusal: UpdateRefusal | null = null;
  #run: UpdateRun | null = null;

  public start(version: UpdateVersionVO): Promise<UpdateRefusal | null> {
    if (this.refusal !== null) {
      return Promise.resolve(this.refusal);
    }
    if (this.#run?.state === "updating") {
      return Promise.resolve("running");
    }
    this.#run = {
      version: version.toString(),
      digest: `sha256:${"0".repeat(64)}`,
      state: "updating",
      startedAt: new Date(),
      failure: null,
    };
    return Promise.resolve(null);
  }

  public read(): Promise<UpdateRun | null> {
    return Promise.resolve(this.#run);
  }

  public settle(failure: UpdateFailure | null): void {
    if (this.#run !== null) {
      this.#run = {
        ...this.#run,
        state: failure === null ? "done" : "failed",
        failure,
      };
    }
  }
}
