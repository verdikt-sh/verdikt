import type { ReleaseChannel } from "@repo/host/host-protocol";

import channels from "../../channels.json" with { type: "json" };

export type Channel = {
  name: ReleaseChannel;
  appId: string | null;
  productName: string;
  scheme: string;
};

const DEV_CHANNEL: Channel = {
  name: "dev",
  appId: null,
  productName: "Verdikt-dev",
  scheme: "verdikt-dev",
};

const SHIPPED_CHANNELS: Channel[] = [
  { name: "stable", ...channels.stable },
  { name: "beta", ...channels.beta },
];

const TEST_CHANNEL: Channel = { name: "test", ...channels.test };

export function resolveChannel(input: {
  packaged: boolean;
  productName: string;
}): Channel {
  if (!input.packaged) {
    return DEV_CHANNEL;
  }
  const channel = [...SHIPPED_CHANNELS, TEST_CHANNEL].find(
    (candidate) => candidate.productName === input.productName,
  );
  if (channel === undefined) {
    throw new Error(`no release channel is named "${input.productName}"`);
  }
  return channel;
}

export function allChannels(): Channel[] {
  return [DEV_CHANNEL, ...SHIPPED_CHANNELS, TEST_CHANNEL];
}

export function isShippedChannel(name: ReleaseChannel): boolean {
  return SHIPPED_CHANNELS.some((channel) => channel.name === name);
}

export function shippedProductNames(): string[] {
  return SHIPPED_CHANNELS.map((channel) => channel.productName);
}
