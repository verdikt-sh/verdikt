import type { INestApplicationContext } from "@nestjs/common";
import { FakeSystemAdapter } from "@repo/core/modules/system/adapters/system/fake-system.adapter";
import { SYSTEM_PORT } from "@repo/core/modules/system/adapters/system/system.port";

export function runOn(app: INestApplicationContext, platform: string): void {
  const system = app.get<symbol, unknown>(SYSTEM_PORT, { strict: false });
  if (!(system instanceof FakeSystemAdapter)) {
    throw new TypeError("the app does not run the fake system");
  }
  system.process = { ...system.process, platform };
}
