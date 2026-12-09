import type { AppCompatibility } from "@repo/core/modules/server/domain/server/server.types";
import {
  CURRENT_PROTOCOL,
  floorOf,
  MIN_SERVER_PROTOCOL,
} from "@repo/server-contract/protocol";

export function appCompatibility(release: string): AppCompatibility {
  return {
    release,
    protocol: CURRENT_PROTOCOL,
    serverFloor: {
      protocol: MIN_SERVER_PROTOCOL,
      release: floorOf(MIN_SERVER_PROTOCOL).firstServerVersion,
    },
  };
}
