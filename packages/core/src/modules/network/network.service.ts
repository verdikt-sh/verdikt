import { Inject, Injectable } from "@nestjs/common";
import {
  NETWORK_PORT,
  type NetworkPort,
} from "@repo/core/modules/network/adapters/network/network.port";

@Injectable()
export class NetworkService {
  public constructor(
    @Inject(NETWORK_PORT) private readonly network: NetworkPort,
  ) {}

  public isOnline(): boolean {
    return this.network.isOnline();
  }
}
