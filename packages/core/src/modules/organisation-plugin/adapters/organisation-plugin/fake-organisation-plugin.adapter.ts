import { basename } from "node:path";

import type {
  OrganisationPluginPort,
  PluginCloneInput,
} from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/organisation-plugin.port";

export interface FakePluginPublication {
  namespace: string | null;
}

interface FakeClone {
  repository: string;
  namespace: string | null;
}

export class FakeOrganisationPluginAdapter implements OrganisationPluginPort {
  public readonly fetches: string[] = [];
  private readonly published = new Map<string, FakePluginPublication>();
  private readonly clones = new Map<string, FakeClone>();

  public publish(repository: string, publication: FakePluginPublication): void {
    this.published.set(repository, { ...publication });
  }

  public withdraw(repository: string): void {
    this.published.delete(repository);
  }

  public clone({ repository, folder }: PluginCloneInput): Promise<boolean> {
    this.fetches.push(repository);
    const publication = this.published.get(repository) ?? null;
    if (publication === null) {
      return Promise.resolve(false);
    }
    this.clones.set(folder, { repository, namespace: publication.namespace });
    return Promise.resolve(true);
  }

  public update({ repository, folder }: PluginCloneInput): Promise<boolean> {
    const clone = this.clones.get(folder) ?? null;
    if (clone === null) {
      return Promise.resolve(false);
    }
    this.fetches.push(repository);
    const publication = this.published.get(repository) ?? null;
    if (publication === null) {
      return Promise.resolve(false);
    }
    this.clones.set(folder, { repository, namespace: publication.namespace });
    return Promise.resolve(true);
  }

  public namespace(folder: string): Promise<string | null> {
    const clone = this.clones.get(folder) ?? null;
    return Promise.resolve(
      clone === null ? null : (clone.namespace ?? basename(folder)),
    );
  }
}
