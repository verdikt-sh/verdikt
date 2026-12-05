import type { InjectionToken } from "@nestjs/common";
import { FakeOrganisationPluginAdapter } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/fake-organisation-plugin.adapter";
import { ORGANISATION_PLUGIN_PORT } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/organisation-plugin.port";
import { ServerService } from "@repo/core/modules/server/server.service";

export const PLUGIN_REPOSITORY = "northwind/agent-skills";

export const PLUGIN_DATA_PATH = "/data/app.db";

export const PLUGIN_CLONE = "/data/organisation-plugins/northwind/agent-skills";

export const PLUGIN_ORGANISATION = "Northwind";

export interface PublishedIdentity {
  organisation: string;
  pluginRepository: string | null;
}

export interface PluginBedOptions {
  namespace: string | null;
}

export class PluginServerStub {
  public pluginRepository: string | null = PLUGIN_REPOSITORY;
  public signedIn = true;

  public current(): Promise<PublishedIdentity | null> {
    return Promise.resolve(
      this.signedIn
        ? {
            organisation: PLUGIN_ORGANISATION,
            pluginRepository: this.pluginRepository,
          }
        : null,
    );
  }
}

export interface PluginOverrides {
  plugins: FakeOrganisationPluginAdapter;
  server: PluginServerStub;
  env: Record<string, string>;
  overrides: { provide: InjectionToken; useValue: unknown }[];
}

export function organisationPluginOverrides(
  options: PluginBedOptions | undefined,
): PluginOverrides {
  const plugins = new FakeOrganisationPluginAdapter();
  const server = new PluginServerStub();
  if (options === undefined) {
    server.signedIn = false;
    return { plugins, server, env: {}, overrides: [] };
  }
  plugins.publish(PLUGIN_REPOSITORY, { namespace: options.namespace });
  return {
    plugins,
    server,
    env: { VERDIKT_DB_PATH: PLUGIN_DATA_PATH },
    overrides: [
      { provide: ORGANISATION_PLUGIN_PORT, useValue: plugins },
      { provide: ServerService, useValue: server },
    ],
  };
}
