import { Injectable } from "@nestjs/common";
import type {
  McpDeclarations,
  McpServer,
} from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

@Injectable()
export class McpCatalogDomainService {
  public merged(listed: readonly McpDeclarations[]): McpDeclarations {
    const byName = new Map<string, McpServer>();
    for (const server of listed.flatMap(({ servers }) => servers)) {
      byName.set(server.name, server);
    }
    const problems = listed.flatMap(({ problem }) =>
      problem === null ? [] : [problem],
    );
    return {
      servers: [...byName.values()].toSorted((a, b) =>
        a.name.localeCompare(b.name, "en"),
      ),
      problem: problems.length === 0 ? null : problems.join(" "),
    };
  }
}
