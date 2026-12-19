import { hostPlatform } from "~/lib/host";

type DeviceKeeper = {
  device: string;
  keyring: string;
};

type KeeperPlatform = "darwin" | "linux" | "browser";

const DEVICE_KEEPERS = {
  darwin: { device: "this Mac", keyring: "the Keychain" },
  linux: { device: "this computer", keyring: "your keyring" },
  browser: { device: "this computer", keyring: "your keyring" },
} as const satisfies Record<KeeperPlatform, DeviceKeeper>;

function keeperPlatformOf(platform: string | null): KeeperPlatform {
  return platform === "darwin" || platform === "linux" ? platform : "browser";
}

export const THIS_DEVICE: DeviceKeeper =
  DEVICE_KEEPERS[keeperPlatformOf(hostPlatform)];

export function flowListText(flows: readonly string[]): string {
  return flows.map((flow) => `/${flow}`).join(", ");
}
