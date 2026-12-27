import { hostPlatform } from "~/lib/host";

type DeviceKeeper = {
  device: string;
  keyring: string;
  keptIn: string;
};

type KeeperPlatform = "darwin" | "linux" | "browser";

const DEVICE_KEEPERS = {
  darwin: {
    device: "this Mac",
    keyring: "the Keychain",
    keptIn: "in the keychain of this Mac",
  },
  linux: {
    device: "this computer",
    keyring: "your keyring",
    keptIn: "on this computer",
  },
  browser: {
    device: "this computer",
    keyring: "your keyring",
    keptIn: "on this computer",
  },
} as const satisfies Record<KeeperPlatform, DeviceKeeper>;

function keeperPlatformOf(platform: string | null): KeeperPlatform {
  return platform === "darwin" || platform === "linux" ? platform : "browser";
}

export const THIS_DEVICE: DeviceKeeper =
  DEVICE_KEEPERS[keeperPlatformOf(hostPlatform)];

export function flowListText(flows: readonly string[]): string {
  return flows.map((flow) => `/${flow}`).join(", ");
}

export function secretUserText({
  flows,
  tools,
}: {
  flows: readonly string[];
  tools: readonly string[];
}): string {
  return [flowListText(flows), ...tools]
    .filter((text) => text !== "")
    .join(", ");
}
