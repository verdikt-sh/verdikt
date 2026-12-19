import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { Flow } from "@repo/core/modules/flow/domain/flow/flow.types";
import { ListSecretsQuery } from "@repo/core/modules/flow/queries/list-secrets/list-secrets.query";
import type { SecretsResponseDto } from "@repo/core/modules/flow/queries/list-secrets/list-secrets.response.dto";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";

function secretUsesOf(flows: readonly Flow[]): Map<string, string[]> {
  const uses = new Map<string, Set<string>>();
  for (const flow of flows) {
    for (const step of flow.definition?.steps ?? []) {
      for (const secret of step.kind === "script" ? step.secrets : []) {
        uses.set(secret, (uses.get(secret) ?? new Set()).add(flow.ref.name));
      }
    }
  }
  return new Map(
    [...uses].map(([secret, names]) => [secret, [...names].toSorted()]),
  );
}

@QueryHandler(ListSecretsQuery)
@Injectable()
export class ListSecretsQueryHandler implements IQueryHandler<ListSecretsQuery> {
  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly secrets: FlowSecretService,
  ) {}

  public async execute(): Promise<SecretsResponseDto> {
    const [overview, uses, groups] = await Promise.all([
      this.secrets.overview(),
      this.catalog.every().then(secretUsesOf),
      this.catalog.groups(new Set()),
    ]);
    const kept = new Set(overview.secrets.map(({ name }) => name));
    const shell = await this.secrets.fromShell(
      [...uses.keys()].filter((name) => !kept.has(name)),
    );
    return {
      place: overview.place,
      fileOffered: overview.fileOffered,
      file: overview.file,
      unreadable: overview.unreadable,
      shortest: overview.shortest,
      kept: overview.secrets.map((secret) => ({
        ...secret,
        usedBy: uses.get(secret.name) ?? [],
      })),
      shell: shell.map((name) => ({ name, usedBy: uses.get(name) ?? [] })),
      flows: [
        ...new Set(
          groups.flatMap(({ flows }) => flows.map(({ name }) => name)),
        ),
      ].toSorted(),
    };
  }
}
