export const KEPT_PLUGINS_PORT = Symbol("KEPT_PLUGINS_PORT");

export interface KeptPlugin {
  namespace: string;
  folder: string;
}

export interface KeptPluginsPort {
  list(): Promise<KeptPlugin[]>;
}
