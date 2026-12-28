import { Inject, Injectable } from "@nestjs/common";
import { ReleaseVersionVO } from "@repo/core/libs/value-objects/release-version.vo";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { ReleaseChannel } from "@repo/core/modules/config/config.config";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  CHECKED_CHANNELS,
  type CheckedChannel,
  type PublishedRelease,
  RELEASE_PORT,
  type ReleasePort,
} from "@repo/core/modules/release/adapters/release/release.port";
import type {
  BreakingChanges,
  ReleaseHistory,
} from "@repo/core/modules/release/domain/breaking-changes/breaking-changes.types";
import { BreakingChangesDomainService } from "@repo/core/modules/release/domain/services/breaking-changes/breaking-changes.domain-service";

const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
export const TEST_URL_CHANNEL = "stable";
export const RELEASE_CHANNEL = Symbol("RELEASE_CHANNEL");

interface Latest {
  release: PublishedRelease | null;
  read: boolean;
}

interface Check {
  at: number;
  latest: Promise<Latest>;
}

interface HistoryCheck {
  at: number;
  history: Promise<ReleaseHistory | null>;
}

export interface NewerRelease extends PublishedRelease {
  breaking: BreakingChanges;
}

export type ReleaseCheck =
  | { status: "newer"; release: NewerRelease }
  | { status: "current" | "unread" | "unchecked"; release: null };

function isChecked(channel: ReleaseChannel): channel is CheckedChannel {
  return CHECKED_CHANNELS.some((checked) => checked === channel);
}

function isNewer(candidate: string, current: string): boolean {
  const next = ReleaseVersionVO.parse(candidate);
  const running = ReleaseVersionVO.parse(current);
  return next !== null && running !== null && next.isAbove(running);
}

@Injectable()
export class ReleaseService {
  #check: Check | null = null;
  #history: HistoryCheck | null = null;

  public constructor(
    @Inject(RELEASE_PORT) private readonly releases: ReleasePort,
    @Inject(RELEASE_CHANNEL) private readonly channel: ReleaseChannel,
    private readonly config: CoreConfigService,
    private readonly clock: ClockService,
    private readonly logging: LoggingService,
    private readonly breaking: BreakingChangesDomainService,
  ) {}

  public async newer(): Promise<NewerRelease | null> {
    const { channel } = this;
    if (!isChecked(channel)) {
      return null;
    }
    return this.newerOf(await this.latest(channel, false));
  }

  public async checkNow(): Promise<ReleaseCheck> {
    const { channel } = this;
    if (!isChecked(channel)) {
      return { status: "unchecked", release: null };
    }
    const latest = await this.latest(channel, true);
    if (!latest.read) {
      return { status: "unread", release: null };
    }
    this.#history = null;
    const release = await this.newerOf(latest);
    return release === null
      ? { status: "current", release: null }
      : { status: "newer", release };
  }

  public async stableAbove(version: string): Promise<NewerRelease | null> {
    if (!isChecked(this.channel)) {
      return null;
    }
    const history = await this.history();
    let newest: PublishedRelease | null = null;
    for (const { isInstallable, ...release } of history?.releases ?? []) {
      if (
        isInstallable &&
        isNewer(release.version, newest?.version ?? version)
      ) {
        newest = release;
      }
    }
    return newest === null ? null : this.withBreaking(newest, version);
  }

  private async newerOf({ release }: Latest): Promise<NewerRelease | null> {
    const running = this.config.getAppVersion();
    return release !== null && isNewer(release.version, running)
      ? this.withBreaking(release, running)
      : null;
  }

  private async withBreaking(
    { version, url }: PublishedRelease,
    from: string,
  ): Promise<NewerRelease> {
    const history = await this.history();
    return {
      version: ReleaseVersionVO.parse(version)?.toString() ?? version,
      url,
      breaking: this.breaking.between({
        from,
        to: version,
        history: history ?? { releases: [], isWhole: false },
      }),
    };
  }

  private history(): Promise<ReleaseHistory | null> {
    const at = this.clock.now().getTime();
    if (this.#history === null || at - this.#history.at >= CHECK_EVERY_MS) {
      this.#history = { at, history: this.askHistory() };
    }
    return this.#history.history;
  }

  private async askHistory(): Promise<ReleaseHistory | null> {
    try {
      return await this.releases.history();
    } catch (error) {
      this.logging.debug("could not read the past releases", {
        error: String(error),
      });
      return null;
    }
  }

  private latest(channel: CheckedChannel, now: boolean): Promise<Latest> {
    const at = this.clock.now().getTime();
    if (now || this.#check === null || at - this.#check.at >= CHECK_EVERY_MS) {
      this.#check = { at, latest: this.ask(channel) };
    }
    return this.#check.latest;
  }

  private async ask(channel: CheckedChannel): Promise<Latest> {
    try {
      return { release: await this.releases.latest(channel), read: true };
    } catch (error) {
      this.logging.debug("could not read the latest release", {
        error: String(error),
      });
      return { release: null, read: false };
    }
  }
}
