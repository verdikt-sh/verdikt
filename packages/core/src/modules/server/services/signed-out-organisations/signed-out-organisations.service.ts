import { Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import type {
  ServerSession,
  SignedOutOrganisation,
} from "@repo/core/modules/server/domain/server/server.types";
import { ServerConnectionsService } from "@repo/core/modules/server/services/server-connections/server-connections.service";

type KnownNames = Record<string, { name: string; origin: string }>;

@Injectable()
export class SignedOutOrganisationsService {
  private readonly logger: LoggerPort;
  private changing: Promise<void> = Promise.resolve();

  public constructor(
    private readonly preferences: PreferenceService,
    private readonly registry: ServerConnectionsService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "server" });
  }

  public remember(
    orgId: string,
    { organisation: name, origin }: ServerSession,
  ): Promise<void> {
    return this.change(orgId, (known) => ({
      ...known,
      [orgId]: { name, origin },
    }));
  }

  public forget(orgId: string): Promise<void> {
    return this.change(orgId, (known) =>
      Object.fromEntries(
        Object.entries(known).filter(([kept]) => kept !== orgId),
      ),
    );
  }

  public async list(): Promise<SignedOutOrganisation[]> {
    if (await this.registry.hasUnreadable()) {
      return [];
    }
    const known = await this.preferences.get("signedOutOrganisations");
    const connected = new Set(
      (await this.registry.all()).map(({ orgId }) => orgId),
    );
    return Object.entries(known).flatMap(([orgId, { name, origin }]) =>
      connected.has(orgId) ? [] : [{ orgId, name, origin }],
    );
  }

  private change(
    orgId: string,
    changed: (known: KnownNames) => KnownNames,
  ): Promise<void> {
    this.changing = this.changing.then(() => this.write(orgId, changed));
    return this.changing;
  }

  private async write(
    orgId: string,
    changed: (known: KnownNames) => KnownNames,
  ): Promise<void> {
    try {
      const known = await this.preferences.get("signedOutOrganisations");
      await this.preferences.set("signedOutOrganisations", changed(known));
    } catch (error) {
      this.logger.warn(
        "the name of an organization signed out of was not kept",
        { orgId, err: error },
      );
    }
  }
}
