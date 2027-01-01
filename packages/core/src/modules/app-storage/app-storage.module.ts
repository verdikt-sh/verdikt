import { type DynamicModule, Module } from "@nestjs/common";
import {
  PAGE_CACHES_PORT,
  type PageCachesPort,
} from "@repo/core/modules/app-storage/adapters/page-caches/page-caches.port";
import { AppStorageService } from "@repo/core/modules/app-storage/app-storage.service";
import { PageCacheListingDomainService } from "@repo/core/modules/app-storage/domain/services/page-cache-listing/page-cache-listing.domain-service";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";

export interface AppStorageModuleOptions {
  pageCaches: PageCachesPort;
}

@Module({})
export class CoreAppStorageModule {
  public static forRoot({
    pageCaches,
  }: AppStorageModuleOptions): DynamicModule {
    return {
      module: CoreAppStorageModule,
      imports: [CoreDeviceStorageModule],
      providers: [
        AppStorageService,
        PageCacheListingDomainService,
        { provide: PAGE_CACHES_PORT, useValue: pageCaches },
      ],
      exports: [AppStorageService],
    };
  }
}
