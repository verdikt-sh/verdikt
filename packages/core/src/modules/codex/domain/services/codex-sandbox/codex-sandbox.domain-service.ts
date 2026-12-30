import { Injectable } from "@nestjs/common";
import type { AgentPermissionMode } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import type { CodexOwnSandbox } from "@repo/core/modules/codex/domain/codex-agent/codex-sandbox.types";

export interface CodexSandboxInput {
  permissionMode: AgentPermissionMode;
  lockedFolder: string | null;
  requestsFolder: string | null;
  isFork: boolean;
  own: CodexOwnSandbox | null;
}

interface LockedSandboxInput extends CodexSandboxInput {
  lockedFolder: string;
}

interface PermissionProfile {
  base: string;
  folders: Readonly<Record<string, "read" | "write">>;
  opensNetwork: boolean;
}

const PROFILE = "verdikt-session";
const READ_ONLY_PROFILE = ":read-only";
const WORKSPACE_PROFILE = ":workspace";
const FULL_ACCESS_PROFILE = ":danger-full-access";
const READ_ONLY = "read-only";
const FULL_ACCESS = "danger-full-access";

const REVIEWED_BY_THE_PERSON = ["-c", 'approvals_reviewer="user"'];

const ASKS_THE_PERSON = ["-a", "on-request", ...REVIEWED_BY_THE_PERSON];

const ASKS_NOTHING_BEYOND = [
  "-c",
  "approval_policy={granular={sandbox_approval=false,rules=false,skill_approval=true,request_permissions=false,mcp_elicitations=true}}",
];

const MODE_FLAGS: Readonly<Record<AgentPermissionMode, readonly string[]>> = {
  own: [],
  ask: ["-s", READ_ONLY, ...ASKS_THE_PERSON],
  "accept-edits": ["-s", "workspace-write", ...ASKS_THE_PERSON],
  auto: ["--approve-for-me"],
  "full-access": ["-s", "danger-full-access", "-a", "never"],
};

@Injectable()
export class CodexSandboxDomainService {
  public argumentsOf(input: CodexSandboxInput): readonly string[] {
    const { permissionMode, lockedFolder, requestsFolder, isFork, own } = input;
    if (lockedFolder !== null) {
      return this.lockedArgumentsOf({ ...input, lockedFolder });
    }
    const flags = MODE_FLAGS[permissionMode];
    if (requestsFolder === null || permissionMode === "full-access") {
      return flags;
    }
    if (permissionMode === "own") {
      return own === null
        ? []
        : this.widenedOwnOf(own, { requestsFolder, isFork });
    }
    if (permissionMode === "accept-edits" && isFork && own !== null) {
      return [
        ...ASKS_THE_PERSON,
        ...this.workspaceProfileOf(own, requestsFolder),
      ];
    }
    return permissionMode === "ask"
      ? [
          ...ASKS_THE_PERSON,
          ...this.writingIn(READ_ONLY_PROFILE, requestsFolder),
        ]
      : [
          ...flags,
          ...(own === null ? [] : this.alsoWriting(own, requestsFolder)),
        ];
  }

  private lockedArgumentsOf({
    permissionMode,
    lockedFolder,
    requestsFolder,
    own,
  }: LockedSandboxInput): string[] {
    const onlyReads =
      permissionMode === "ask" ||
      (permissionMode === "own" && own?.sandboxMode === READ_ONLY);
    const asksThePerson =
      permissionMode === "ask" || permissionMode === "accept-edits";
    return [
      ...ASKS_NOTHING_BEYOND,
      ...(asksThePerson ? REVIEWED_BY_THE_PERSON : []),
      ...this.profileArgumentsOf({
        base: onlyReads ? READ_ONLY_PROFILE : WORKSPACE_PROFILE,
        folders: {
          [lockedFolder]: "read",
          ...(requestsFolder === null ? {} : { [requestsFolder]: "write" }),
        },
        opensNetwork: true,
      }),
    ];
  }

  private widenedOwnOf(
    own: CodexOwnSandbox,
    { requestsFolder, isFork }: { requestsFolder: string; isFork: boolean },
  ): string[] {
    const { permissionProfile, sandboxMode } = own;
    if (permissionProfile !== null) {
      return permissionProfile === FULL_ACCESS_PROFILE
        ? []
        : this.writingIn(permissionProfile, requestsFolder);
    }
    if (sandboxMode === FULL_ACCESS) {
      return [];
    }
    if (sandboxMode === READ_ONLY) {
      return this.writingIn(READ_ONLY_PROFILE, requestsFolder);
    }
    return isFork
      ? this.workspaceProfileOf(own, requestsFolder)
      : this.alsoWriting(own, requestsFolder);
  }

  private workspaceProfileOf(
    { writableRoots, networkAccess }: CodexOwnSandbox,
    folder: string,
  ): string[] {
    return this.profileArgumentsOf({
      base: WORKSPACE_PROFILE,
      folders: Object.fromEntries(
        [...writableRoots, folder].map((root) => [root, "write"] as const),
      ),
      opensNetwork: networkAccess,
    });
  }

  private alsoWriting(
    { writableRoots }: Pick<CodexOwnSandbox, "writableRoots">,
    folder: string,
  ): string[] {
    const roots = [...writableRoots, folder];
    return [
      "-c",
      `sandbox_workspace_write.writable_roots=${JSON.stringify(roots)}`,
    ];
  }

  private writingIn(base: string, folder: string): string[] {
    return this.profileArgumentsOf({
      base,
      folders: { [folder]: "write" },
      opensNetwork: false,
    });
  }

  private profileArgumentsOf({
    base,
    folders,
    opensNetwork,
  }: PermissionProfile): string[] {
    const filesystem = Object.entries(folders)
      .map(([folder, access]) => `${JSON.stringify(folder)}="${access}"`)
      .join(",");
    const network = opensNetwork ? ",network={enabled=true}" : "";
    return [
      "-c",
      `permissions.${PROFILE}={extends=${JSON.stringify(base)},filesystem={${filesystem}}${network}}`,
      "-c",
      `default_permissions="${PROFILE}"`,
    ];
  }
}
