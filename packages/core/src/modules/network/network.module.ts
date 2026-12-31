import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeNetworkAdapter } from "@repo/core/modules/network/adapters/network/fake-network.adapter";
import {
  NETWORK_PORT,
  type NetworkPort,
} from "@repo/core/modules/network/adapters/network/network.port";
import { SystemNetworkAdapter } from "@repo/core/modules/network/adapters/network/system-network.adapter";
import { NetworkService } from "@repo/core/modules/network/network.service";

function createNetworkAdapter(config: CoreConfigService): NetworkPort {
  return config.getAdapterMode() === "fake"
    ? new FakeNetworkAdapter()
    : new SystemNetworkAdapter();
}

@Module({
  providers: [
    {
      provide: NETWORK_PORT,
      useFactory: createNetworkAdapter,
      inject: [CoreConfigService],
    },
    NetworkService,
  ],
  exports: [NetworkService],
})
export class CoreNetworkModule {}
