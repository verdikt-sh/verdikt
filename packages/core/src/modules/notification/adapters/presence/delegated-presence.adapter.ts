import type {
  Presence,
  PresenceDelegate,
  PresencePort,
} from "@repo/core/modules/notification/adapters/presence/presence.port";

export class DelegatedPresenceAdapter implements PresencePort {
  public constructor(private readonly delegate: PresenceDelegate) {}

  public async look(): Promise<Presence | null> {
    return this.delegate();
  }
}
