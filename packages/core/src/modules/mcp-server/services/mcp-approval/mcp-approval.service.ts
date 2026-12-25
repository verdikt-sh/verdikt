import { posix } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  MCP_DISK_PORT,
  type McpDiskPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";
import type {
  LocalMcpServer,
  McpCode,
} from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import {
  McpApprovalDomainService,
  type McpCodeFile,
  type McpCodePath,
} from "@repo/core/modules/mcp-server/domain/services/mcp-approval/mcp-approval.domain-service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface McpApproval {
  script: string;
  content: string;
  unreadable: string[];
}

export interface McpCodePlace {
  checkout: string;
  worktree: string | ((path: string) => Promise<McpCode>);
}

@Injectable()
export class McpApprovalService {
  public constructor(
    @Inject(MCP_DISK_PORT) private readonly disk: McpDiskPort,
    private readonly approvals: McpApprovalDomainService,
    private readonly trust: TrustService,
  ) {}

  public async approvalOf(
    server: LocalMcpServer,
    place: McpCodePlace,
  ): Promise<McpApproval> {
    const found = await Promise.all(
      this.approvals
        .codePathsOf(server, place.checkout)
        .map((path) => this.codeAt(path, place)),
    );
    const files = found.flat();
    return {
      script: this.approvals.scriptOf(server),
      content: this.approvals.textOf(server, files),
      unreadable: this.approvals.unreadableIn(files),
    };
  }

  public async approved(
    server: LocalMcpServer,
    place: McpCodePlace,
  ): Promise<boolean> {
    const { script, content, unreadable } = await this.approvalOf(
      server,
      place,
    );
    if (unreadable.length > 0) {
      return false;
    }
    const { question } = await this.trust.check({
      root: server.root,
      script,
      content,
    });
    return question === null;
  }

  private async codeAt(
    { path, place, isEnvironment, isExact, loadedAs }: McpCodePath,
    { checkout, worktree }: McpCodePlace,
  ): Promise<McpCodeFile[]> {
    const at = async (one: string): Promise<McpCodeFile> => {
      if (place === "device") {
        const code = await this.disk.code({
          root: "/",
          path: posix.relative("/", one),
        });
        return {
          path: one,
          isEnvironment,
          code:
            code.kind === "unreadable" && !this.approvals.isCode(one)
              ? { kind: "missing" }
              : code,
        };
      }
      if (place === "checkout") {
        return {
          path: posix.join(checkout, one),
          code: await this.disk.code({ root: checkout, path: one }),
          isEnvironment,
        };
      }
      return {
        path: one,
        isEnvironment,
        code: await (typeof worktree === "string"
          ? this.disk.code({ root: worktree, path: one })
          : worktree(one)),
      };
    };
    const exact = isExact ? await at(path) : null;
    if (exact !== null && this.approvals.isThere(exact)) {
      return [exact];
    }
    const loaded = await Promise.all(loadedAs.map(at));
    return loaded.filter((file) => this.approvals.isThere(file));
  }
}
