import { Global, Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeSystemAdapter } from "@repo/core/modules/system/adapters/system/fake-system.adapter";
import { NodeSystemAdapter } from "@repo/core/modules/system/adapters/system/node-system.adapter";
import {
  SYSTEM_PORT,
  type SystemPort,
} from "@repo/core/modules/system/adapters/system/system.port";
import { GetHostInfoQueryHandler } from "@repo/core/modules/system/queries/get-host-info/get-host-info.query-handler";
import { SystemService } from "@repo/core/modules/system/system.service";

export function createSystemAdapter(config: CoreConfigService): SystemPort {
  return config.getAdapterMode() === "fake"
    ? new FakeSystemAdapter()
    : new NodeSystemAdapter(config.getHostPlatform());
}

@Global()
@Module({
  providers: [
    {
      provide: SYSTEM_PORT,
      useFactory: createSystemAdapter,
      inject: [CoreConfigService],
    },
    SystemService,
    GetHostInfoQueryHandler,
  ],
  exports: [SystemService],
})
export class CoreSystemModule {}
