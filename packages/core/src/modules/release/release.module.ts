import { type DynamicModule, Global, Module } from "@nestjs/common";
import type { ReleaseChannel } from "@repo/core/modules/config/config.config";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeReleaseAdapter } from "@repo/core/modules/release/adapters/release/fake-release.adapter";
import { GithubReleaseAdapter } from "@repo/core/modules/release/adapters/release/github-release.adapter";
import {
  RELEASE_PORT,
  type ReleasePort,
} from "@repo/core/modules/release/adapters/release/release.port";
import { BreakingChangesDomainService } from "@repo/core/modules/release/domain/services/breaking-changes/breaking-changes.domain-service";
import { CheckReleasesNowQueryHandler } from "@repo/core/modules/release/queries/check-releases-now/check-releases-now.query-handler";
import { FindNewerReleaseQueryHandler } from "@repo/core/modules/release/queries/find-newer-release/find-newer-release.query-handler";
import {
  TEST_URL_CHANNEL,
  RELEASE_CHANNEL,
  ReleaseService,
} from "@repo/core/modules/release/release.service";

const LATEST_RELEASE_URL =
  "https://api.github.com/repos/verdikt-sh/verdikt/releases/latest";
const HISTORY_URL = "https://api.github.com/repos/verdikt-sh/verdikt/releases";
const RELEASES_URL = `${HISTORY_URL}?per_page=30`;
const LATEST_SUFFIX = /\/latest$/;
const LATEST_RELEASE_TIMEOUT_MS = 10_000;
const TEST_URL_CHANNELS: readonly ReleaseChannel[] = ["dev", "test"];

export interface ReleaseModuleOptions {
  testUrl: string | null;
}

function honoredTestUrl(
  config: CoreConfigService,
  testUrl: string | null,
): string | null {
  return TEST_URL_CHANNELS.includes(config.getReleaseChannel())
    ? testUrl
    : null;
}

@Global()
@Module({})
export class CoreReleaseModule {
  public static forRoot({ testUrl }: ReleaseModuleOptions): DynamicModule {
    return {
      module: CoreReleaseModule,
      providers: [
        {
          provide: RELEASE_PORT,
          useFactory: (config: CoreConfigService): ReleasePort =>
            config.getAdapterMode() === "fake"
              ? new FakeReleaseAdapter()
              : new GithubReleaseAdapter({
                  latestUrl:
                    honoredTestUrl(config, testUrl) ?? LATEST_RELEASE_URL,
                  releasesUrl: RELEASES_URL,
                  historyUrl:
                    honoredTestUrl(config, testUrl)?.replace(
                      LATEST_SUFFIX,
                      "",
                    ) ?? HISTORY_URL,
                  timeoutMs: LATEST_RELEASE_TIMEOUT_MS,
                  platform: config.getHostPlatform(),
                }),
          inject: [CoreConfigService],
        },
        {
          provide: RELEASE_CHANNEL,
          useFactory: (config: CoreConfigService): ReleaseChannel =>
            honoredTestUrl(config, testUrl) === null
              ? config.getReleaseChannel()
              : TEST_URL_CHANNEL,
          inject: [CoreConfigService],
        },
        BreakingChangesDomainService,
        ReleaseService,
        FindNewerReleaseQueryHandler,
        CheckReleasesNowQueryHandler,
      ],
      exports: [ReleaseService],
    };
  }
}
