import { Injectable } from "@nestjs/common";
import type {
  AppCompatibility,
  ServerCompatibility,
  ServerIncompatibility,
} from "@repo/core/modules/server/domain/server/server.types";

@Injectable()
export class CompatibilityDomainService {
  public compare(
    app: AppCompatibility,
    server: ServerCompatibility,
  ): ServerIncompatibility | null {
    if (app.protocol < server.appFloor.protocol) {
      return {
        outdated: "app",
        version: app.release,
        neededVersion: server.appFloor.release,
      };
    }
    if (server.protocol < app.serverFloor.protocol) {
      return {
        outdated: "server",
        version: server.release,
        neededVersion: app.serverFloor.release,
      };
    }
    return null;
  }

  public same(
    one: ServerIncompatibility | null,
    other: ServerIncompatibility | null,
  ): boolean {
    if (one === null || other === null) {
      return one === other;
    }
    return (
      one.outdated === other.outdated &&
      one.version === other.version &&
      one.neededVersion === other.neededVersion
    );
  }
}
