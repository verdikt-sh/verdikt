import { Inject, Injectable } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import {
  AccountsService,
  type AppVersionCount,
} from "~/accounts/accounts.service";
import {
  PUBLISHED_RELEASE_PORT,
  type PublishedReleasePort,
} from "~/server-update/adapters/published-release/published-release.port";
import {
  SERVER_UPDATE_PORT,
  type ServerUpdatePort,
} from "~/server-update/adapters/server-update/server-update.port";
import { ServerUpdateRefusedException } from "~/server-update/domain/server-update.exceptions";
import type {
  UpdateRefusal,
  UpdateRun,
  UpdateWay,
} from "~/server-update/domain/server-update.types";
import { UpdateVersionVO } from "~/server-update/domain/update-version.vo";

export interface ServerUpdateStatus {
  version: string;
  way: UpdateWay;
  run: UpdateRun | null;
  appVersions: AppVersionCount[];
}

@Injectable()
export class ServerUpdateService {
  #isStarting = false;

  public constructor(
    @Inject(SERVER_UPDATE_PORT) private readonly updates: ServerUpdatePort,
    @Inject(PUBLISHED_RELEASE_PORT)
    private readonly releases: PublishedReleasePort,
    @Inject(CoreConfigService)
    private readonly config: Pick<CoreConfigService, "getAppVersion">,
    @Inject(AccountsService)
    private readonly accounts: Pick<AccountsService, "countAppVersions">,
    @Inject(LoggingService)
    private readonly logging: Pick<LoggingService, "info" | "warn">,
  ) {}

  public async read(): Promise<ServerUpdateStatus> {
    const [run, appVersions] = await Promise.all([
      this.run(),
      this.accounts.countAppVersions(),
    ]);
    return {
      version: this.config.getAppVersion(),
      way: this.updates.way,
      run,
      appVersions,
    };
  }

  public async start({
    version,
    memberId,
  }: {
    version: string;
    memberId: string;
  }): Promise<void> {
    const from = this.config.getAppVersion();
    const target = this.targetOf(version);
    const refusal =
      target === null ? "version-refused" : await this.startOnce(target);
    if (refusal !== null) {
      this.logging.warn("a server update was refused", {
        memberId,
        from,
        refusal,
      });
      throw new ServerUpdateRefusedException(refusal);
    }
    this.logging.info("a server update started", {
      memberId,
      from,
      to: version,
    });
  }

  private targetOf(version: string): UpdateVersionVO | null {
    const target = UpdateVersionVO.parse(version);
    const running = UpdateVersionVO.parse(this.config.getAppVersion());
    return target !== null && running !== null && target.isAbove(running)
      ? target
      : null;
  }

  private async startOnce(
    target: UpdateVersionVO,
  ): Promise<UpdateRefusal | null> {
    if (this.#isStarting) {
      return "running";
    }
    this.#isStarting = true;
    try {
      return (
        (await this.releaseRefusal(target)) ??
        (await this.updates.start(target))
      );
    } finally {
      this.#isStarting = false;
    }
  }

  private async releaseRefusal(
    target: UpdateVersionVO,
  ): Promise<UpdateRefusal | null> {
    if (this.updates.way === "none") {
      return null;
    }
    try {
      return (await this.releases.isPublished(target))
        ? null
        : "version-refused";
    } catch (error) {
      this.logging.warn("the release of the server could not be checked", {
        err: error,
      });
      return "release-unread";
    }
  }

  private async run(): Promise<UpdateRun | null> {
    try {
      return await this.updates.read();
    } catch (error) {
      this.logging.warn("the state of the server update could not be read", {
        err: error,
      });
      return null;
    }
  }
}
