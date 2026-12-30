import type {
  Presence,
  PresencePort,
} from "@repo/core/modules/notification/adapters/presence/presence.port";

export class FakePresenceAdapter implements PresencePort {
  private presence: Presence | null = { isLocked: false, idleMs: 0 };

  public set(presence: Presence | null): void {
    this.presence = presence;
  }

  public look(): Promise<Presence | null> {
    return Promise.resolve(this.presence);
  }
}
