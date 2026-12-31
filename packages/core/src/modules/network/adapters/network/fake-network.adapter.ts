import type { NetworkPort } from "@repo/core/modules/network/adapters/network/network.port";

export class FakeNetworkAdapter implements NetworkPort {
  #isOnline = true;

  public isOnline(): boolean {
    return this.#isOnline;
  }

  public goOffline(): void {
    this.#isOnline = false;
  }

  public goOnline(): void {
    this.#isOnline = true;
  }
}
