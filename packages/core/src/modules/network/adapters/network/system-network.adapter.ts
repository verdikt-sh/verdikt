import { networkInterfaces } from "node:os";

import type { NetworkPort } from "@repo/core/modules/network/adapters/network/network.port";

const LINK_LOCAL = /^(?:169\.254\.|fe[89ab])/iu;

export class SystemNetworkAdapter implements NetworkPort {
  public constructor(
    private readonly interfaces: typeof networkInterfaces = networkInterfaces,
  ) {}

  public isOnline(): boolean {
    return Object.values(this.interfaces())
      .flatMap((addresses) => addresses ?? [])
      .some(({ internal, address }) => !internal && !LINK_LOCAL.test(address));
  }
}
