export const PRESENCE_PORT = Symbol("PRESENCE_PORT");

export interface Presence {
  isLocked: boolean;
  idleMs: number;
}

export interface PresencePort {
  look(): Promise<Presence | null>;
}

export type PresenceDelegate = () => Promise<Presence | null>;
