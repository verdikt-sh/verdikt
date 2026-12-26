import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  KEPT_PLUGINS_PORT,
  type KeptPluginsPort,
} from "@repo/core/modules/skill/adapters/kept-plugins/kept-plugins.port";
import {
  SKILL_DISK_PORT,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import { SkillCatalogDomainService } from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import {
  SKILL_FILE,
  SKILLS_FOLDER,
} from "@repo/core/modules/skill/services/skill-files/skill-files.service";

const NAMESPACE_SEPARATOR = ":";

export interface KeptSkill {
  plugin: string;
  file: string;
}

@Injectable()
export class KeptSkillService {
  public constructor(
    @Inject(KEPT_PLUGINS_PORT) private readonly plugins: KeptPluginsPort,
    @Inject(SKILL_DISK_PORT) private readonly disk: SkillDiskPort,
    private readonly catalog: SkillCatalogDomainService,
  ) {}

  public async find(name: string): Promise<KeptSkill | null> {
    const separator = name.indexOf(NAMESPACE_SEPARATOR);
    if (separator < 1) {
      return null;
    }
    const namespace = name.slice(0, separator);
    const kept = (await this.plugins.list()).filter(
      (plugin) => plugin.namespace === namespace,
    );
    for (const { folder } of kept) {
      const skills = join(folder, SKILLS_FOLDER);
      const place =
        this.catalog
          .projectFolders(await this.disk.files(skills))
          .get(name.slice(separator + 1)) ?? null;
      if (place !== null) {
        return { plugin: folder, file: join(skills, place, SKILL_FILE) };
      }
    }
    return null;
  }
}
