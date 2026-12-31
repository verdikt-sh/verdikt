export const NETWORK_PORT = Symbol("NETWORK_PORT");

export interface NetworkPort {
  isOnline(): boolean;
}
