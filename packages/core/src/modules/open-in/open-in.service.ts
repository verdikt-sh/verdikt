import { Inject, Injectable } from "@nestjs/common";
import {
  LAUNCHER_PORT,
  type LauncherPort,
} from "@repo/core/modules/open-in/adapters/launcher/launcher.port";
import { OPEN_IN_CATALOG } from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import type { OpenInCatalog } from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { OpenInLaunchDomainService } from "@repo/core/modules/open-in/domain/services/open-in-launch/open-in-launch.domain-service";

@Injectable()
export class OpenInService {
  public constructor(
    private readonly launch: OpenInLaunchDomainService,
    @Inject(LAUNCHER_PORT) private readonly launcher: LauncherPort,
    @Inject(OPEN_IN_CATALOG) private readonly catalog: OpenInCatalog,
  ) {}

  public async reveal(path: string): Promise<void> {
    const outcome = await this.launcher.launch(this.launch.revealPlan(path));
    this.launch.settle(this.catalog.fileManager, outcome);
  }
}
