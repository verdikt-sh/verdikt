import { Inject, Injectable } from "@nestjs/common";
import { strictUtf8 } from "@repo/core/libs/fs/script-file";
import {
  MCP_DISK_PORT,
  MCP_FILE_MAX_BYTES,
  type McpDiskPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";
import type {
  LocalMcpServer,
  McpDeclarations,
  McpServer,
  McpSource,
} from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import { McpCatalogDomainService } from "@repo/core/modules/mcp-server/domain/services/mcp-catalog/mcp-catalog.domain-service";
import { declarationsOf } from "@repo/core/modules/mcp-server/mappers/mcp-declaration.mapper";
import {
  type McpApproval,
  McpApprovalService,
  type McpCodePlace,
} from "@repo/core/modules/mcp-server/services/mcp-approval/mcp-approval.service";
import {
  type McpGrantOutcome,
  type McpGrantRequest,
  McpGrantService,
} from "@repo/core/modules/mcp-server/services/mcp-grant/mcp-grant.service";
import {
  type McpSignInStart,
  McpSignInService,
} from "@repo/core/modules/mcp-server/services/mcp-sign-in/mcp-sign-in.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";

export {
  MCP_SERVER_NAME,
  MCP_SERVER_NAME_PROBLEM,
  MCP_SERVER_ORIGINS,
  type LocalMcpServer,
  type McpCode,
  type McpDeclarations,
  type McpServer,
} from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
export type { McpCodePlace } from "@repo/core/modules/mcp-server/services/mcp-approval/mcp-approval.service";
export type { McpGrantOutcome } from "@repo/core/modules/mcp-server/services/mcp-grant/mcp-grant.service";
export type { McpSignInStart } from "@repo/core/modules/mcp-server/services/mcp-sign-in/mcp-sign-in.service";
export { NO_MCP_SERVERS } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.catalog";

export const PROJECT_MCP_FILE = ".verdikt/mcp.yaml";
export const PERSONAL_MCP_SHOWN = `~/${PROJECT_MCP_FILE}`;

export interface ProjectMcpInput {
  root: string;
  commit: string | null;
  declaredIn?: string;
}

@Injectable()
export class McpServerService {
  public constructor(
    @Inject(MCP_DISK_PORT) private readonly disk: McpDiskPort,
    private readonly repos: RepoService,
    private readonly catalog: McpCatalogDomainService,
    private readonly grants: McpGrantService,
    private readonly signIns: McpSignInService,
    private readonly approvals: McpApprovalService,
  ) {}

  public approvalOf(
    server: LocalMcpServer,
    place: McpCodePlace,
  ): Promise<McpApproval> {
    return this.approvals.approvalOf(server, place);
  }

  public isProjectServer(script: string): boolean {
    return this.approvals.isServerOf(PROJECT_MCP_FILE, script);
  }

  public isPersonalServer(script: string): boolean {
    return this.approvals.isServerOf(PERSONAL_MCP_SHOWN, script);
  }

  public personalRoot(): string {
    return this.disk.home();
  }

  public grant(request: McpGrantRequest): Promise<McpGrantOutcome> {
    return this.grants.grant(request);
  }

  public revoke(id: string): Promise<void> {
    return this.grants.revoke(id);
  }

  public granted(id: string): boolean {
    return this.grants.granted(id);
  }

  public signIn(serverUrl: string): Promise<McpSignInStart> {
    return this.signIns.start(serverUrl);
  }

  public signInSettled(serverUrl: string): Promise<boolean> {
    return this.signIns.settled(serverUrl);
  }

  public signedIn(serverUrl: string): Promise<boolean> {
    return this.signIns.signedIn(serverUrl);
  }

  public async projectAt({
    root,
    commit,
    declaredIn = root,
  }: ProjectMcpInput): Promise<McpDeclarations> {
    return this.declared({
      source: { origin: "project", root: declaredIn, file: PROJECT_MCP_FILE },
      text:
        commit === null
          ? await this.disk.read({ root, path: PROJECT_MCP_FILE })
          : await this.atCommit({ root, commit }),
    });
  }

  public async personal(): Promise<McpDeclarations> {
    const root = this.personalRoot();
    return this.declared({
      source: { origin: "personal", root, file: PERSONAL_MCP_SHOWN },
      text: await this.disk.read({ root, path: PROJECT_MCP_FILE }),
    });
  }

  public merged(listed: readonly McpDeclarations[]): McpDeclarations {
    return this.catalog.merged(listed);
  }

  public changedBetween(
    before: McpDeclarations,
    after: McpDeclarations,
  ): McpServer[] {
    return this.catalog.changedBetween(before, after);
  }

  private async atCommit({
    root,
    commit,
  }: {
    root: string;
    commit: string;
  }): Promise<string | null> {
    const blob = await this.repos.baseFile({
      root,
      commit,
      path: PROJECT_MCP_FILE,
      maxBytes: MCP_FILE_MAX_BYTES,
    });
    return blob?.mode === "file" && blob.bytes !== null
      ? strictUtf8(blob.bytes)
      : null;
  }

  private declared({
    source,
    text,
  }: {
    source: McpSource;
    text: string | null;
  }): McpDeclarations {
    if (text === null) {
      return this.catalog.merged([]);
    }
    const { servers, problem } = declarationsOf(text, source);
    return {
      servers,
      problem: problem === null ? null : `${source.file}: ${problem}`,
    };
  }
}
