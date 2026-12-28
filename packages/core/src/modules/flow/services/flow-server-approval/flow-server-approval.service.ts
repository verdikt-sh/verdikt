import { createHash } from "node:crypto";

import { Injectable } from "@nestjs/common";
import {
  DIGEST_MAX_BYTES,
  SCRIPT_MAX_BYTES,
  strictUtf8,
} from "@repo/core/libs/fs/script-file";
import type { ServerCode } from "@repo/core/modules/flow/domain/flow/flow-snapshot-launch.types";
import type { SnapshotStep } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { UnreadScript } from "@repo/core/modules/flow/domain/flow/unread-script.types";
import type { ReceivingScript } from "@repo/core/modules/flow/domain/services/asked-scripts/asked-scripts.domain-service";
import {
  type LocalMcpServer,
  type McpCode,
  type McpCodePlace,
  type McpServer,
  McpServerService,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export interface LaunchedServersInput {
  steps: readonly SnapshotStep[];
  repoId: string;
  startRef: string | null;
  taskId: string | null;
}

export interface StepServersInput {
  servers: readonly McpServer[];
  repoId: string;
  worktree: string;
}

export interface ServerApprovals {
  scripts: ReceivingScript[];
  unread: UnreadScript[];
  code: ServerCode[];
}

const NOTHING_ASKED: ServerApprovals = { scripts: [], unread: [], code: [] };

function codeOf(bytes: Uint8Array): McpCode {
  const content = bytes.length > SCRIPT_MAX_BYTES ? null : strictUtf8(bytes);
  return content === null
    ? {
        kind: "hidden",
        why: bytes.length > SCRIPT_MAX_BYTES ? "too-big" : "not-text",
        target: null,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      }
    : { kind: "file", content };
}

function localOf(servers: readonly McpServer[]): LocalMcpServer[] {
  return servers.filter(
    (server): server is LocalMcpServer => server.kind === "local",
  );
}

@Injectable()
export class FlowServerApprovalService {
  public constructor(
    private readonly mcp: McpServerService,
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly trust: TrustService,
  ) {}

  public async launched({
    steps,
    repoId,
    startRef,
    taskId,
  }: LaunchedServersInput): Promise<ServerApprovals> {
    const servers = localOf(
      steps
        .flatMap((step) =>
          step.kind === "flow" ? [step, ...step.flow.steps] : [step],
        )
        .flatMap((step) => (step.kind === "skill" ? step.mcp : [])),
    );
    if (servers.length === 0) {
      return NOTHING_ASKED;
    }
    const { root } = await this.repos.get(repoId);
    return this.askedOf(servers, {
      checkout: root,
      worktree: await this.worktreeOf(root, { startRef, taskId }),
    });
  }

  public async inStep({
    servers,
    repoId,
    worktree,
  }: StepServersInput): Promise<ServerApprovals> {
    const local = localOf(servers);
    if (local.length === 0) {
      return NOTHING_ASKED;
    }
    const { root } = await this.repos.get(repoId);
    return this.askedOf(local, { checkout: root, worktree });
  }

  private async askedOf(
    servers: readonly LocalMcpServer[],
    place: McpCodePlace,
  ): Promise<ServerApprovals> {
    const approvals = await Promise.all(
      servers.map(async (server) => ({
        server,
        approval: await this.mcp.approvalOf(server, place),
      })),
    );
    return {
      scripts: approvals.map(({ server, approval }) => ({
        level: server.origin,
        root: server.root,
        path: approval.script,
        content: approval.content,
        secrets: [],
        fingerprint: this.trust.fingerprintOf(approval.content),
      })),
      unread: approvals.flatMap(({ approval }) =>
        approval.unreadable.map((path) => ({ path, missing: false })),
      ),
      code: approvals.flatMap(({ server, approval }) =>
        approval.code.map((code) => ({ server: server.name, ...code })),
      ),
    };
  }

  private async worktreeOf(
    root: string,
    { startRef, taskId }: { startRef: string | null; taskId: string | null },
  ): Promise<McpCodePlace["worktree"]> {
    const place = taskId === null ? null : await this.worktrees.placeOf(taskId);
    if (place !== null) {
      return place.path;
    }
    const base = await this.repos.startAt({ root, ref: startRef });
    if (base === null) {
      return root;
    }
    return async (path) => {
      const blob = await this.repos.baseFile({
        root,
        commit: base.commit,
        path,
        maxBytes: DIGEST_MAX_BYTES,
      });
      if (blob === null) {
        return { kind: "missing" };
      }
      if (blob.mode === "link") {
        return { kind: "hidden", why: "link", target: null, sha256: null };
      }
      if (blob.mode === "other") {
        return { kind: "other" };
      }
      return blob.mode === "unread" || blob.bytes === null
        ? { kind: "unreadable" }
        : codeOf(blob.bytes);
    };
  }
}
