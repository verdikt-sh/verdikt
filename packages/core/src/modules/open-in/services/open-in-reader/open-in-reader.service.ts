import { Inject, Injectable } from "@nestjs/common";
import {
  DETECTED_APPS_PORT,
  type DetectedAppsPort,
} from "@repo/core/modules/open-in/adapters/detected-apps/detected-apps.port";
import { OPEN_IN_CATALOG } from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import type {
  OpenInCatalog,
  OpenInEntry,
  OpenInItem,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { OpenInListDomainService } from "@repo/core/modules/open-in/domain/services/open-in-list/open-in-list.domain-service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";

export interface OpenInListRead {
  items: OpenInItem[];
  detected: boolean;
}

@Injectable()
export class OpenInReaderService {
  public constructor(
    private readonly preferences: PreferenceService,
    @Inject(DETECTED_APPS_PORT) private readonly apps: DetectedAppsPort,
    private readonly list: OpenInListDomainService,
    @Inject(OPEN_IN_CATALOG) private readonly catalog: OpenInCatalog,
  ) {}

  public async read(): Promise<OpenInListRead> {
    const [stored, detected] = await Promise.all([
      this.stored(),
      this.apps.detect(this.catalog.apps),
    ]);
    return {
      items: this.list.merge(stored, detected),
      detected: detected !== null,
    };
  }

  public stored(): Promise<OpenInEntry[]> {
    return this.preferences.get("openIn");
  }
}
