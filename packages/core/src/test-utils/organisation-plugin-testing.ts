import type { InjectionToken } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { FakeOrganisationPluginAdapter } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/fake-organisation-plugin.adapter";
import { ORGANISATION_PLUGIN_PORT } from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/organisation-plugin.port";
import { FAKE_ORGANISATION_ID } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { ServerConnection } from "@repo/core/modules/server/server.service";
import { ServerService } from "@repo/core/modules/server/server.service";

export const PLUGIN_REPOSITORY = "northwind/agent-skills";

export const PLUGIN_DATA_PATH = "/data/app.db";

export const PLUGIN_ORGANISATION_ID = FAKE_ORGANISATION_ID;

export const PLUGIN_CLONE = `/data/organisation-plugins/${PLUGIN_ORGANISATION_ID}/northwind/agent-skills`;

export const PLUGIN_ORGANISATION = "Northwind";

export interface PluginBedOptions {
  namespace: string | null;
}

export class PluginServerStub {
  public pluginRepository: string | null = PLUGIN_REPOSITORY;
  public signedIn = true;
  public link: ServerConnection["link"] = "reachable";
  public unreadable = false;

  public hasUnreadableSession(): Promise<boolean> {
    return Promise.resolve(this.unreadable);
  }

  public connections(): Promise<ServerConnection[]> {
    const connection = this.signedInConnection();
    return Promise.resolve(connection === null ? [] : [connection]);
  }

  public connection(orgId: string): Promise<ServerConnection | null> {
    return Promise.resolve(
      orgId === PLUGIN_ORGANISATION_ID ? this.signedInConnection() : null,
    );
  }

  public answerHoldersWith(): void {}

  public shownOrganisation(): Promise<string | null> {
    return Promise.resolve(this.signedIn ? PLUGIN_ORGANISATION_ID : null);
  }

  private signedInConnection(): ServerConnection | null {
    return this.signedIn
      ? {
          orgId: PLUGIN_ORGANISATION_ID,
          session: {
            origin: "https://verdikt.northwind.dev",
            host: "verdikt.northwind.dev",
            token: "token",
            organisation: PLUGIN_ORGANISATION,
            organisationId: PLUGIN_ORGANISATION_ID,
            pluginRepository: this.pluginRepository,
            documents: null,
            memberId: "0193f5a0-7c1e-7a00-8000-0000000000a1",
            email: "alex@northwind.dev",
            role: "member",
          },
          link: this.link,
          incompatibility: null,
        }
      : null;
  }
}

export interface PluginOverrides {
  plugins: FakeOrganisationPluginAdapter;
  server: PluginServerStub;
  env: Record<string, string>;
  overrides: { provide: InjectionToken; useValue: unknown }[];
}

export function pluginServerOf(module: TestingModule): PluginServerStub {
  const server: unknown = module.get(ServerService);
  if (!(server instanceof PluginServerStub)) {
    throw new TypeError("the bed runs no plugin server stub");
  }
  return server;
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
