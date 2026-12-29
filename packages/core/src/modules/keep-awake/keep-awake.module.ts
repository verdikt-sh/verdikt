import { type DynamicModule, Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  DelegatedKeepAwakeAdapter,
  type KeepAwakeDelegate,
} from "@repo/core/modules/keep-awake/adapters/keep-awake/delegated-keep-awake.adapter";
import { FakeKeepAwakeAdapter } from "@repo/core/modules/keep-awake/adapters/keep-awake/fake-keep-awake.adapter";
import {
  KEEP_AWAKE_PORT,
  type KeepAwakePort,
} from "@repo/core/modules/keep-awake/adapters/keep-awake/keep-awake.port";
import { KeepAwakeService } from "@repo/core/modules/keep-awake/keep-awake.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreToolModule } from "@repo/core/modules/tool/tool.module";

export interface KeepAwakeModuleOptions {
  keepAwake: KeepAwakeDelegate;
}

@Module({})
export class CoreKeepAwakeModule {
  public static forRoot({ keepAwake }: KeepAwakeModuleOptions): DynamicModule {
    return {
      module: CoreKeepAwakeModule,
      imports: [
        CorePreferenceModule,
        CoreScriptModule,
        CoreSessionModule,
        CoreToolModule,
      ],
      providers: [
        {
          provide: KEEP_AWAKE_PORT,
          useFactory: (config: CoreConfigService): KeepAwakePort =>
            config.getAdapterMode() === "fake"
              ? new FakeKeepAwakeAdapter()
              : new DelegatedKeepAwakeAdapter(keepAwake),
          inject: [CoreConfigService],
        },
        KeepAwakeService,
      ],
    };
  }
}
