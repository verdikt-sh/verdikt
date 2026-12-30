import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { oneSpace, type SpaceRead } from "@repo/core/libs/space/space-read";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { Flow } from "@repo/core/modules/flow/domain/flow/flow.types";
import { ListSecretsQuery } from "@repo/core/modules/flow/queries/list-secrets/list-secrets.query";
import type { SecretsResponseDto } from "@repo/core/modules/flow/queries/list-secrets/list-secrets.response.dto";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import {
  type ToolSecretUse,
  ToolService,
} from "@repo/core/modules/tool/tool.service";

function namesOf(
  uses: ReadonlyMap<string, Set<string>>,
): Map<string, string[]> {
  return new Map(
    [...uses].map(([secret, names]) => [secret, [...names].toSorted()]),
  );
}

function toolUsesOf(tools: readonly ToolSecretUse[]): Map<string, string[]> {
  const uses = new Map<string, Set<string>>();
  for (const { name, secrets } of tools) {
    for (const secret of secrets) {
      uses.set(secret, (uses.get(secret) ?? new Set()).add(name));
    }
  }
  return namesOf(uses);
}

function secretUsesOf(flows: readonly Flow[]): Map<string, string[]> {
  const uses = new Map<string, Set<string>>();
  for (const flow of flows) {
    for (const step of flow.definition?.steps ?? []) {
      for (const secret of step.kind === "script" ? step.secrets : []) {
        uses.set(secret, (uses.get(secret) ?? new Set()).add(flow.ref.name));
      }
    }
  }
  return namesOf(uses);
}

@QueryHandler(ListSecretsQuery)
@Injectable()
export class ListSecretsQueryHandler implements IQueryHandler<ListSecretsQuery> {
  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly secrets: FlowSecretService,
    private readonly tools: ToolService,
  ) {}

  public async execute({
    props: { from },
  }: ListSecretsQuery): Promise<SecretsResponseDto> {
    const read: SpaceRead =
      "kind" in from ? from : oneSpace(await this.secrets.spaceOf(from));
    const [overview, uses, groups, tools] = await Promise.all([
      "taskId" in from && read.kind === "one"
        ? this.secrets.overviewReadBy(read.orgId)
        : this.secrets.overview(read),
      this.catalog.every().then(secretUsesOf),
      this.catalog.groups(),
      this.tools.secretUses(),
    ]);
    const toolUses = toolUsesOf(tools);
    const kept = new Set(overview.secrets.map(({ name }) => name));
    const shell = await this.secrets.fromShell({
      read,
      names: [...uses.keys()].filter((name) => !kept.has(name)),
    });
    return {
      place: overview.place,
      fileOffered: overview.fileOffered,
      file: overview.file,
      unreadable: overview.unreadable,
      shortest: overview.shortest,
      kept: overview.secrets.map((secret) => ({
        ...secret,
        usedBy: uses.get(secret.name) ?? [],
        usedByTools: toolUses.get(secret.name) ?? [],
      })),
      shell: shell.map((name) => ({ name, usedBy: uses.get(name) ?? [] })),
      flows: [
        ...new Set(
          groups.flatMap(({ flows }) => flows.map(({ name }) => name)),
        ),
      ].toSorted(),
      tools: [...new Set(tools.map(({ name }) => name))].toSorted(),
    };
  }
}
