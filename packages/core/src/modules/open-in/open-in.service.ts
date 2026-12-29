import { dirname } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  LAUNCHER_PORT,
  type LauncherPort,
} from "@repo/core/modules/open-in/adapters/launcher/launcher.port";
import {
  OPEN_IN_DISK_PORT,
  type OpenInDiskPort,
} from "@repo/core/modules/open-in/adapters/open-in-disk/open-in-disk.port";
import {
  DEFAULT_APP,
  OPEN_IN_CATALOG,
} from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import type { OpenInCatalog } from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { OpenInLaunchDomainService } from "@repo/core/modules/open-in/domain/services/open-in-launch/open-in-launch.domain-service";
import { OpenInListDomainService } from "@repo/core/modules/open-in/domain/services/open-in-list/open-in-list.domain-service";
import { OpenInLauncherService } from "@repo/core/modules/open-in/services/open-in-launcher/open-in-launcher.service";
import { OpenInReaderService } from "@repo/core/modules/open-in/services/open-in-reader/open-in-reader.service";

export interface OpenInEditorInput {
  path: string;
  cwd?: string | undefined;
}

export interface OpenedFile {
  name: string;
  shown: string;
}

@Injectable()
export class OpenInService {
  public constructor(
    private readonly launch: OpenInLaunchDomainService,
    private readonly list: OpenInListDomainService,
    private readonly reader: OpenInReaderService,
    private readonly launches: OpenInLauncherService,
    @Inject(LAUNCHER_PORT) private readonly launcher: LauncherPort,
    @Inject(OPEN_IN_DISK_PORT) private readonly disk: OpenInDiskPort,
    @Inject(OPEN_IN_CATALOG) private readonly catalog: OpenInCatalog,
  ) {}

  public async reveal(path: string): Promise<OpenedFile> {
    const outcome = await this.launcher.launch(this.launch.revealPlan(path));
    this.launch.settle(this.catalog.fileManager, outcome);
    return {
      name: this.catalog.fileManager.name,
      shown: this.disk.shown(path),
    };
  }

  public async openInDefaultApp(path: string): Promise<OpenedFile> {
    await this.launches.open({
      target: DEFAULT_APP,
      path,
      worktree: dirname(path),
    });
    return { name: DEFAULT_APP.name, shown: this.disk.shown(path) };
  }

  public async openInEditor({
    path,
    cwd = dirname(path),
  }: OpenInEditorInput): Promise<OpenedFile> {
    const target = this.list.defaultEditor((await this.reader.read()).items);
    await this.launches.open({ target, path, worktree: cwd });
    return {
      name: target.name,
      shown: this.launch.shown(target, this.disk.shown(path)),
    };
  }
}
