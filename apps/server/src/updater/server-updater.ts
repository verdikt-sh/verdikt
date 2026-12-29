import type { Logger } from "@repo/logging/logger";

import { UpdateVersionVO } from "~/server-update/domain/update-version.vo";
import {
  type DockerContainer,
  type DockerEngine,
  DockerRefusal,
  type DockerImage,
} from "~/updater/docker-engine";
import { replacementOf } from "~/updater/replacement";
import type {
  UpdaterFailure,
  UpdaterRefusal,
  UpdaterRun,
} from "~/updater/updater-protocol";

const PUBLISHED_IMAGE = "ghcr.io/verdikt-sh/verdikt-server";
const INSTALLED_IMAGE = {
  repository: "verdikt-server",
  tag: "installed",
} as const;
const INSTALLED_REFERENCE = `${INSTALLED_IMAGE.repository}:${INSTALLED_IMAGE.tag}`;

const SET_ASIDE = "-before-update";
const VERSION_VARIABLE = "VERDIKT_APP_VERSION=";
const POLL_MS = 1_000;
const NEW_SERVER_LIMIT_MS = 60 * 60_000;
const OLD_SERVER_LIMIT_MS = 3 * 60_000;

type Readiness = "ready" | "stopped" | "late";

interface Pair {
  serving: DockerContainer | null;
  aside: DockerContainer | null;
}

export interface ServerUpdaterOptions {
  docker: DockerEngine;
  project: string;
  logger: Pick<Logger, "info" | "warn" | "error">;
  now: () => Date;
  pollMs?: number;
  newServerLimitMs?: number;
  oldServerLimitMs?: number;
}

function versionOf({ Config }: DockerContainer | DockerImage): string | null {
  const entry = (Config?.Env ?? []).findLast((variable) =>
    variable.startsWith(VERSION_VARIABLE),
  );
  return entry?.slice(VERSION_VARIABLE.length) ?? null;
}

function nameOf(container: DockerContainer): string {
  return container.Name.replace(/^\//, "");
}

function isAbove(target: UpdateVersionVO, running: string | null): boolean {
  const current = UpdateVersionVO.parse(running ?? "");
  return current !== null && target.isAbove(current);
}

export class ServerUpdater {
  #run: UpdaterRun | null = null;
  #isBusy = false;
  #work: Promise<void> = Promise.resolve();

  public constructor(private readonly options: ServerUpdaterOptions) {}

  public get run(): UpdaterRun | null {
    return this.#run;
  }

  public settled(): Promise<void> {
    return this.#work;
  }

  public async start(version: string): Promise<UpdaterRefusal | null> {
    const target = UpdateVersionVO.parse(version);
    if (target === null) {
      return "version-refused";
    }
    if (this.#isBusy) {
      return "running";
    }
    this.#isBusy = true;
    let refusal: UpdaterRefusal | null = "other-image";
    try {
      const { serving, aside } = await this.pair();
      if (serving?.Config.Image === INSTALLED_REFERENCE) {
        refusal = isAbove(target, versionOf(serving))
          ? null
          : "version-refused";
      }
      if (refusal === null && serving !== null) {
        if (aside !== null) {
          await this.options.docker.remove(aside.Id);
        }
        this.begin(target.toString());
        this.work(() => this.replace(serving, target.toString()));
      }
      return refusal;
    } finally {
      if (refusal !== null || this.#run?.state !== "updating") {
        this.#isBusy = false;
      }
    }
  }

  public async recover(): Promise<void> {
    const { serving, aside } = await this.pair();
    if (aside === null) {
      return;
    }
    this.options.logger.warn("an update was cut short, finishing it");
    this.#isBusy = true;
    this.begin((serving === null ? null : versionOf(serving)) ?? "0.0.0");
    this.work(() =>
      serving === null || serving.State.Status === "created"
        ? this.putBack(aside, "interrupted")
        : this.settle(serving.Id, aside),
    );
  }

  private begin(version: string): void {
    this.#run = {
      version,
      digest: null,
      state: "updating",
      startedAt: this.options.now().toISOString(),
      failure: null,
    };
  }

  private end(failure: UpdaterFailure | null): void {
    if (this.#run !== null) {
      const { version, digest } = this.#run;
      this.#run = {
        ...this.#run,
        state: failure === null ? "done" : "failed",
        failure,
      };
      if (failure === null) {
        this.options.logger.info("the server was updated", {
          version,
          digest,
        });
      } else {
        this.options.logger.error("the server was not updated", {
          version,
          digest,
          failure,
        });
      }
    }
  }

  private work(task: () => Promise<void>): void {
    this.#work = task()
      .catch((error: unknown) => {
        this.options.logger.error("the update stopped on an error", {
          err: error,
        });
        this.end("unknown");
      })
      .finally(() => {
        this.#isBusy = false;
      });
  }

  private async pair(): Promise<Pair> {
    const containers = await this.options.docker.containersOf({
      "com.docker.compose.project": this.options.project,
      "com.docker.compose.service": "server",
      "com.docker.compose.oneoff": "False",
    });
    return {
      serving:
        containers.find((one) => !nameOf(one).endsWith(SET_ASIDE)) ?? null,
      aside: containers.find((one) => nameOf(one).endsWith(SET_ASIDE)) ?? null,
    };
  }

  private async replace(old: DockerContainer, version: string): Promise<void> {
    const { docker } = this.options;
    const image = await this.pulled(version);
    if (image === null) {
      this.end("image-missing");
      return;
    }
    const oldImage = await docker.image(old.Image);
    const { container, otherNetworks } = replacementOf({
      container: old,
      image: oldImage,
      reference: INSTALLED_REFERENCE,
      imageId: image.Id,
    });
    let started: string;
    try {
      await docker.rename(old.Id, `${nameOf(old)}${SET_ASIDE}`);
      await docker.stop(old.Id);
      await docker.tag(image.Id, INSTALLED_IMAGE);
      started = await docker.create(nameOf(old), container);
      for (const other of otherNetworks) {
        await docker.connect(started, other);
      }
      await docker.start(started);
    } catch (error) {
      this.options.logger.error("the new server did not start", {
        err: error,
      });
      await this.putBack(old, "not-ready");
      return;
    }
    await this.settle(started, old);
  }

  private async pulled(version: string): Promise<DockerImage | null> {
    const { docker, logger } = this.options;
    try {
      const digest = await docker.digestOf(`${PUBLISHED_IMAGE}:${version}`);
      logger.info("the image of the update was resolved", { version, digest });
      if (this.#run !== null) {
        this.#run = { ...this.#run, digest };
      }
      await docker.pull(PUBLISHED_IMAGE, digest);
      const image = await docker.image(`${PUBLISHED_IMAGE}@${digest}`);
      if (versionOf(image) === version) {
        return image;
      }
      logger.warn("the image does not hold the version it is named after", {
        version,
      });
    } catch (error) {
      if (!(error instanceof DockerRefusal)) {
        throw error;
      }
      logger.warn("the image could not be pulled", { version, err: error });
    }
    return null;
  }

  private async settle(id: string, old: DockerContainer): Promise<void> {
    const readiness = await this.readiness(
      id,
      this.options.newServerLimitMs ?? NEW_SERVER_LIMIT_MS,
    );
    if (readiness === "stopped") {
      await this.putBack(old, "not-ready");
      return;
    }
    if (readiness === "ready") {
      await this.options.docker.remove(old.Id);
    }
    this.end(readiness === "ready" ? null : "stopped");
  }

  private async putBack(
    old: DockerContainer,
    failure: UpdaterFailure,
  ): Promise<void> {
    const { docker, oldServerLimitMs = OLD_SERVER_LIMIT_MS } = this.options;
    const { serving, aside } = await this.pair();
    if (serving !== null && serving.Id !== old.Id) {
      await docker.remove(serving.Id);
    }
    await docker.tag(old.Image, INSTALLED_IMAGE);
    if (aside?.Id === old.Id) {
      await docker.rename(old.Id, nameOf(aside).slice(0, -SET_ASIDE.length));
    }
    await docker.start(old.Id);
    const readiness = await this.readiness(old.Id, oldServerLimitMs);
    this.end(readiness === "ready" ? failure : "stopped");
  }

  private async readiness(id: string, limitMs: number): Promise<Readiness> {
    const { docker, pollMs = POLL_MS } = this.options;
    const before = (await docker.container(id)).RestartCount;
    const deadline = performance.now() + limitMs;
    while (performance.now() < deadline) {
      const { State, RestartCount } = await docker.container(id);
      if (State.Health?.Status === "healthy") {
        return "ready";
      }
      if (
        RestartCount > before ||
        ["exited", "dead", "restarting"].includes(State.Status)
      ) {
        return "stopped";
      }
      await new Promise((resolve) => {
        setTimeout(resolve, pollMs);
      });
    }
    return "late";
  }
}
