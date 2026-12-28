import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";
import { DeviceListRunner } from "@repo/host/command/runners/device/device-list.runner";

export const deviceRunners: RunnersOf<"device"> = {
  "device list": new DeviceListRunner(),
  "device sign-out": fromCard("device sign-out"),
};
