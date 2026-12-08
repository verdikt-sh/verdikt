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

interface Check {
  at: number;
  latest: Promise<PublishedRelease | null>;
}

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
    const latest = await this.latest(channel);
    return latest !== null &&
      isNewer(latest.version, this.config.getAppVersion())
      ? latest
      : null;
  }

  private latest(channel: CheckedChannel): Promise<PublishedRelease | null> {
    const now = this.clock.now().getTime();
    if (this.#check === null || now - this.#check.at >= CHECK_EVERY_MS) {
      this.#check = { at: now, latest: this.ask(channel) };
    }
    return this.#check.latest;
  }

  private async ask(channel: CheckedChannel): Promise<PublishedRelease | null> {
    try {
      return await this.releases.latest(channel);
    } catch (error) {
      this.logging.debug("could not read the latest release", {
        error: String(error),
      });
      return null;
    }
  }
}
