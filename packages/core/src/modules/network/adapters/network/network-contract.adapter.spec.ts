import type { NetworkInterfaceInfo } from "node:os";

import { FakeNetworkAdapter } from "@repo/core/modules/network/adapters/network/fake-network.adapter";
import type { NetworkPort } from "@repo/core/modules/network/adapters/network/network.port";
import { SystemNetworkAdapter } from "@repo/core/modules/network/adapters/network/system-network.adapter";
import { describe, expect, it } from "vitest";

function addressOf(
  address: string,
  { internal = false }: { internal?: boolean } = {},
): NetworkInterfaceInfo {
  return {
    address,
    internal,
    family: "IPv4",
    netmask: "255.255.255.0",
    mac: "00:00:00:00:00:00",
    cidr: null,
  };
}

function networkWith(...addresses: NetworkInterfaceInfo[]): NetworkPort {
  return new SystemNetworkAdapter(() => ({ one: addresses }));
}

function fakeOffline(): NetworkPort {
  const network = new FakeNetworkAdapter();
  network.goOffline();
  return network;
}

describe.each([
  {
    name: "SystemNetworkAdapter",
    online: (): NetworkPort => networkWith(addressOf("192.168.1.10")),
    offline: (): NetworkPort =>
      networkWith(addressOf("127.0.0.1", { internal: true })),
  },
  {
    name: "FakeNetworkAdapter",
    online: (): NetworkPort => new FakeNetworkAdapter(),
    offline: fakeOffline,
  },
])("$name", ({ online, offline }) => {
  it("is online when the computer has a network", () => {
    expect(online().isOnline()).toBe(true);
  });

  it("is offline when the computer has none", () => {
    expect(offline().isOnline()).toBe(false);
  });
});

describe("SystemNetworkAdapter", () => {
  it("answers for this computer", () => {
    expect(typeof new SystemNetworkAdapter().isOnline()).toBe("boolean");
  });

  it.each(["169.254.10.2", "fe80::1", "FE80::1"])(
    "is offline with only %s, an address no router gave",
    (address) => {
      expect(networkWith(addressOf(address)).isOnline()).toBe(false);
    },
  );

  it("is online with one good address among others", () => {
    expect(
      networkWith(addressOf("fe80::1"), addressOf("2001:db8::1")).isOnline(),
    ).toBe(true);
  });

  it("is offline with no interface at all", () => {
    expect(new SystemNetworkAdapter(() => ({})).isOnline()).toBe(false);
  });
});

describe("FakeNetworkAdapter", () => {
  it("comes back online", () => {
    const network = new FakeNetworkAdapter();

    network.goOffline();
    network.goOnline();

    expect(network.isOnline()).toBe(true);
  });
});
