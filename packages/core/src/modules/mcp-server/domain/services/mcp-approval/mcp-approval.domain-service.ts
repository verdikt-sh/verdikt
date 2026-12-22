import { isAbsolute, normalize, sep } from "node:path";

import { Injectable } from "@nestjs/common";
import type { LocalMcpServer } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

export interface McpCodeFile {
  path: string;
  content: string;
}

@Injectable()
export class McpApprovalDomainService {
  public scriptOf({ file, name }: LocalMcpServer): string {
    return `${file}#${name}`;
  }

  public codePathsOf({ command, args }: LocalMcpServer): string[] {
    const paths = [command, ...args].flatMap((word) => {
      if (word.startsWith("-") || word.includes("://") || isAbsolute(word)) {
        return [];
      }
      const below = normalize(word);
      return below === "." || below === ".." || below.startsWith(`..${sep}`)
        ? []
        : [below];
    });
    return [...new Set(paths)];
  }

  public textOf(
    { command, args, secrets }: LocalMcpServer,
    code: readonly McpCodeFile[],
  ): string {
    return [
      `command: ${JSON.stringify(command)}`,
      `args: ${JSON.stringify(args)}`,
      `secrets: ${JSON.stringify(secrets)}`,
      "",
      ...code.flatMap(({ path, content }) => [`--- ${path}`, content]),
    ].join("\n");
  }
}
