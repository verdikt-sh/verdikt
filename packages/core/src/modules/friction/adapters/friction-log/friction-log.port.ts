import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";

export const FRICTION_LOG_PORT = Symbol("FRICTION_LOG_PORT");

export interface FrictionLogEntry {
  friction: Friction | null;
  end: number;
}

export interface FrictionLogPage {
  entries: FrictionLogEntry[];
  end: number;
}

export interface FrictionLogPort {
  append(friction: Friction): Promise<void>;
  readFrom(offset: number, limit: number): Promise<FrictionLogPage>;
}
