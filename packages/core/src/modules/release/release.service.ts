import { Inject, Injectable } from "@nestjs/common";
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
import { ReleaseVersionVO } from "@repo/core/modules/release/domain/release-version/release-version.vo";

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

export type ReleaseCheck =
  | { status: "newer"; release: PublishedRelease }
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

  public constructor(
    @Inject(RELEASE_PORT) private readonly releases: ReleasePort,
    @Inject(RELEASE_CHANNEL) private readonly channel: ReleaseChannel,
    private readonly config: CoreConfigService,
    private readonly clock: ClockService,
    private readonly logging: LoggingService,
  ) {}

  public async newer(): Promise<PublishedRelease | null> {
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
    const release = this.newerOf(latest);
    return release === null
      ? { status: "current", release: null }
      : { status: "newer", release };
  }

  private newerOf({ release }: Latest): PublishedRelease | null {
    return release !== null &&
      isNewer(release.version, this.config.getAppVersion())
      ? release
      : null;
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
