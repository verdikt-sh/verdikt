import type {
  KeptPlugin,
  KeptPluginsPort,
} from "@repo/core/modules/skill/adapters/kept-plugins/kept-plugins.port";

export class InMemoryKeptPluginsAdapter implements KeptPluginsPort {
  private readonly plugins: KeptPlugin[] = [];

  public keep(plugin: KeptPlugin): void {
    this.plugins.push(plugin);
  }

  public list(): Promise<KeptPlugin[]> {
    return Promise.resolve([...this.plugins]);
  }
}
