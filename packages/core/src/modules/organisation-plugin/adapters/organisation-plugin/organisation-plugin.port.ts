export const ORGANISATION_PLUGIN_PORT = Symbol("ORGANISATION_PLUGIN_PORT");

export interface PluginCloneInput {
  repository: string;
  folder: string;
}

export interface OrganisationPluginPort {
  clone(input: PluginCloneInput): Promise<boolean>;
  update(input: PluginCloneInput): Promise<boolean>;
  namespace(folder: string): Promise<string | null>;
  folders(parent: string): Promise<string[]>;
  remove(folder: string): Promise<void>;
}
