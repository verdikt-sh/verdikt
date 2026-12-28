import type { INestApplicationContext } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { FakeReleaseAdapter } from "@repo/core/modules/release/adapters/release/fake-release.adapter";
import { RELEASE_PORT } from "@repo/core/modules/release/adapters/release/release.port";
import { BreakingChangesDomainService } from "@repo/core/modules/release/domain/services/breaking-changes/breaking-changes.domain-service";
import { ReleaseService } from "@repo/core/modules/release/release.service";
import { UpdatePhaseDomainService } from "@repo/core/modules/server-update/domain/services/update-phase/update-phase.domain-service";
import { ServerUpdateService } from "@repo/core/modules/server-update/server-update.service";
import type { BootedServer } from "@repo/core/test-utils/server-service-testing";

export type { FakeReleaseAdapter };
export type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";

export function fakeReleases(): FakeReleaseAdapter {
  return new FakeReleaseAdapter();
}

export function fakeReleasesOf(
  app: INestApplicationContext,
): FakeReleaseAdapter {
  const releases = app.get<unknown>(RELEASE_PORT, { strict: false });
  if (!(releases instanceof FakeReleaseAdapter)) {
    throw new TypeError("expected the fake releases");
  }
  return releases;
}

export function serverUpdatesOf(
  { module, service }: BootedServer,
  releases: FakeReleaseAdapter,
): ServerUpdateService {
  const clock = module.get(ClockService);
  const config = module.get(CoreConfigService);
  return new ServerUpdateService(
    service,
    new ReleaseService(
      releases,
      "stable",
      config,
      clock,
      module.get(LoggingService),
      new BreakingChangesDomainService(),
    ),
    module.get(PreferenceService),
    clock,
    config,
    new UpdatePhaseDomainService(),
  );
}
