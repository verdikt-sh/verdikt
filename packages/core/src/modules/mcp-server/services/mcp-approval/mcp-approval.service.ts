import { Inject, Injectable } from "@nestjs/common";
import {
  MCP_DISK_PORT,
  type McpDiskPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";
import type { LocalMcpServer } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import {
  McpApprovalDomainService,
  type McpCodeFile,
} from "@repo/core/modules/mcp-server/domain/services/mcp-approval/mcp-approval.domain-service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface McpApproval {
  script: string;
  content: string;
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
    folder: string,
  ): Promise<McpApproval> {
    const code: McpCodeFile[] = [];
    for (const path of this.approvals.codePathsOf(server)) {
      const content = await this.disk.read({ root: folder, path });
      if (content !== null) {
        code.push({ path, content });
      }
    }
    return {
      script: this.approvals.scriptOf(server),
      content: this.approvals.textOf(server, code),
    };
  }

  public async approved(
    server: LocalMcpServer,
    folder: string,
  ): Promise<boolean> {
    const { script, content } = await this.approvalOf(server, folder);
    const { question } = await this.trust.check({
      root: server.root,
      script,
      content,
    });
    return question === null;
  }
}
