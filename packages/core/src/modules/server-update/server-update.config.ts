import { floorOf, MIN_APP_PROTOCOL } from "@repo/server-contract/protocol";

export function appFloorOfThisApp(): string {
  return floorOf(MIN_APP_PROTOCOL).firstAppVersion;
}
