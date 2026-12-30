export const KEEP_AWAKE_PORT = Symbol("KEEP_AWAKE_PORT");

export interface KeepAwakePort {
  set(isAwake: boolean): void;
}

export type KeepAwakeDelegate = (isAwake: boolean) => void;
