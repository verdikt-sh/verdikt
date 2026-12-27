import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { isNamedBy } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { ListToolUsesQuery } from "@repo/core/modules/flow/queries/list-tool-uses/list-tool-uses.query";
import type { ToolUsesResponseDto } from "@repo/core/modules/flow/queries/list-tool-uses/list-tool-uses.response.dto";
import {
  type CatalogRead,
  FlowCatalogService,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  type OfferedTool,
  ToolService,
} from "@repo/core/modules/tool/tool.service";

interface Offer {
  root: string | null;
  tools: readonly OfferedTool[];
}

interface Use {
  root: string | null;
  name: string;
  usedBy: Set<string>;
  allowedIn: Set<string>;
}

@QueryHandler(ListToolUsesQuery)
@Injectable()
export class ListToolUsesQueryHandler implements IQueryHandler<ListToolUsesQuery> {
  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly repos: RepoService,
    private readonly tools: ToolService,
  ) {}

  public async execute(): Promise<ToolUsesResponseDto> {
    const [reads, repos] = await Promise.all([
      this.catalog.reads(),
      this.repos.connected(),
    ]);
    const ids = new Map(repos.map(({ root, id }) => [root, id]));
    const uses = new Map<string, Use>();
    for (const read of reads) {
      this.addUsesIn(read, uses);
    }
    return {
      uses: [...uses.values()].flatMap(({ root, name, usedBy, allowedIn }) => {
        const repoId = root === null ? null : (ids.get(root) ?? null);
        return root !== null && repoId === null
          ? []
          : [
              {
                repoId,
                name,
                usedBy: [...usedBy].toSorted(),
                allowedIn: [...allowedIn].toSorted(),
              },
            ];
      }),
    };
  }

  private offersOf({ place, read }: CatalogRead): Offer[] {
    return place.level === "personal"
      ? [
          { root: null, tools: place.personalTools },
          ...place.repos.map(({ repoPath, tools }) => ({
            root: repoPath,
            tools,
          })),
        ]
      : [
          {
            root: place.repoPath,
            tools: this.tools.merged([place.tools, read.localTools]),
          },
        ];
  }

  private addUsesIn(catalog: CatalogRead, uses: Map<string, Use>): void {
    const { flows, locals } = catalog.read;
    const offers = this.offersOf(catalog);
    for (const flow of [
      ...flows,
      ...[...locals.values()].map((local) => local.flow),
    ]) {
      for (const step of flow.definition?.steps ?? []) {
        if (step.kind === "tool") {
          const isRun = (tool: OfferedTool) => tool.name === step.tool;
          for (const use of this.usesOf(offers, { uses, isUsed: isRun })) {
            use.usedBy.add(flow.ref.name);
          }
        } else if (step.kind === "skill" && step.tools.length > 0) {
          const isAllowed = (tool: OfferedTool) =>
            step.tools.some((name) => isNamedBy(tool, name));
          for (const use of this.usesOf(offers, { uses, isUsed: isAllowed })) {
            use.allowedIn.add(flow.ref.name);
          }
        }
      }
    }
  }

  private usesOf(
    offers: readonly Offer[],
    {
      uses,
      isUsed,
    }: { uses: Map<string, Use>; isUsed: (tool: OfferedTool) => boolean },
  ): Use[] {
    return offers.flatMap((offer) =>
      offer.tools.filter(isUsed).map(({ level, name }) => {
        const root = level === "personal" ? null : offer.root;
        const key = JSON.stringify([root, name]);
        const use = uses.get(key) ?? {
          root,
          name,
          usedBy: new Set<string>(),
          allowedIn: new Set<string>(),
        };
        uses.set(key, use);
        return use;
      }),
    );
  }
}
