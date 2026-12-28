import { dirname, join } from "node:path";

import { type DynamicModule, Module } from "@nestjs/common";
import { AccountFolderService } from "@repo/core/modules/account-folder/account-folder.service";
import {
  ACCOUNT_FOLDER_PORT,
  type AccountFolderPort,
} from "@repo/core/modules/account-folder/adapters/account-folder/account-folder.port";
import { InMemoryAccountFolderAdapter } from "@repo/core/modules/account-folder/adapters/account-folder/in-memory-account-folder.adapter";
import { NodeAccountFolderAdapter } from "@repo/core/modules/account-folder/adapters/account-folder/node-account-folder.adapter";
import { ACCOUNT_FOLDER_LAYOUT } from "@repo/core/modules/account-folder/domain/account-folder.catalog";
import type { AccountFolderLayout } from "@repo/core/modules/account-folder/domain/account-folder.types";
import { CoreConfigService } from "@repo/core/modules/config/config.service";

const FAKE_ROOT = "/verdikt";

@Module({})
export class CoreAccountFolderModule {
  public static laidOutAs(layout: AccountFolderLayout): DynamicModule {
    return {
      module: CoreAccountFolderModule,
      providers: [
        { provide: ACCOUNT_FOLDER_LAYOUT, useValue: layout },
        {
          provide: ACCOUNT_FOLDER_PORT,
          useFactory: (config: CoreConfigService): AccountFolderPort =>
            config.getAdapterMode() === "fake"
              ? new InMemoryAccountFolderAdapter({
                  root: join(FAKE_ROOT, layout.accounts),
                })
              : new NodeAccountFolderAdapter({
                  root: join(dirname(config.getSqlitePath()), layout.accounts),
                }),
          inject: [CoreConfigService],
        },
        AccountFolderService,
      ],
      exports: [AccountFolderService],
    };
  }
}
