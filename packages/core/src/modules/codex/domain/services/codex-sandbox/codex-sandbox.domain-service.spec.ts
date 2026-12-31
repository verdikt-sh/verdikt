import { CodexSandboxDomainService } from "@repo/core/modules/codex/domain/services/codex-sandbox/codex-sandbox.domain-service";
import { describe, expect, it } from "vitest";

const REQUESTS = "/data/command-mailbox/s1/requests";
const LOCKED = "/work/repo/.verdikt/tasks/t1";
const OWN = {
  sandboxMode: null,
  permissionProfile: null,
  writableRoots: ["/opt/shared"],
  networkAccess: false,
};
const NOTHING = {
  permissionMode: "own",
  lockedFolder: null,
  requestsFolder: null,
  isFork: false,
  own: OWN,
} as const;

const REVIEWED_BY_THE_PERSON = ["-c", 'approvals_reviewer="user"'];

const ASKS_THE_PERSON = ["-a", "on-request", ...REVIEWED_BY_THE_PERSON];

const NO_REQUEST_BEYOND =
  "approval_policy={granular={sandbox_approval=false,rules=false,skill_approval=true,request_permissions=false,mcp_elicitations=true}}";

function profileOf(base: string, rest: string): string[] {
  return [
    "-c",
    `permissions.verdikt-session={extends="${base}",${rest}}`,
    "-c",
    'default_permissions="verdikt-session"',
  ];
}

const sandboxes = new CodexSandboxDomainService();

describe("CodexSandboxDomainService", () => {
  it.each([
    { mode: "own", flags: [] },
    { mode: "ask", flags: ["-s", "read-only", ...ASKS_THE_PERSON] },
    {
      mode: "accept-edits",
      flags: ["-s", "workspace-write", ...ASKS_THE_PERSON],
    },
    { mode: "auto", flags: ["--approve-for-me"] },
    { mode: "full-access", flags: ["-s", "danger-full-access", "-a", "never"] },
  ] as const)("asks Codex for $flags in the mode $mode", ({ mode, flags }) => {
    expect(sandboxes.argumentsOf({ ...NOTHING, permissionMode: mode })).toEqual(
      flags,
    );
  });

  it.each([
    {
      mode: "ask",
      flags: [
        ...ASKS_THE_PERSON,
        ...profileOf(":read-only", `filesystem={"${REQUESTS}"="write"}`),
      ],
    },
    {
      mode: "accept-edits",
      flags: [
        "-s",
        "workspace-write",
        ...ASKS_THE_PERSON,
        "-c",
        `sandbox_workspace_write.writable_roots=["/opt/shared","${REQUESTS}"]`,
      ],
    },
    {
      mode: "auto",
      flags: [
        "--approve-for-me",
        "-c",
        `sandbox_workspace_write.writable_roots=["/opt/shared","${REQUESTS}"]`,
      ],
    },
    { mode: "full-access", flags: ["-s", "danger-full-access", "-a", "never"] },
  ] as const)(
    "lets the agent write its requests, and nothing more, in the mode $mode",
    ({ mode, flags }) => {
      expect(
        sandboxes.argumentsOf({
          ...NOTHING,
          permissionMode: mode,
          requestsFolder: REQUESTS,
        }),
      ).toEqual(flags);
    },
  );

  it("never gives a folder with --add-dir, which Codex refuses for a conversation it resumes", () => {
    for (const permissionMode of ["accept-edits", "auto"] as const) {
      const flags = sandboxes.argumentsOf({
        ...NOTHING,
        permissionMode,
        requestsFolder: REQUESTS,
        own: { ...OWN, writableRoots: [] },
      });

      expect(flags).not.toContain("--add-dir");
      expect(flags).toContain(
        `sandbox_workspace_write.writable_roots=["${REQUESTS}"]`,
      );
    }
  });

  it.each([
    {
      mode: "accept-edits",
      flags: ["-s", "workspace-write", ...ASKS_THE_PERSON],
    },
    { mode: "auto", flags: ["--approve-for-me"] },
  ] as const)(
    "leaves the folders the user opened alone in the mode $mode when they could not be read",
    ({ mode, flags }) => {
      expect(
        sandboxes.argumentsOf({
          ...NOTHING,
          permissionMode: mode,
          requestsFolder: REQUESTS,
          own: null,
        }),
      ).toEqual(flags);
    },
  );

  it.each([
    {
      own: OWN,
      flags: [
        "-c",
        `sandbox_workspace_write.writable_roots=["/opt/shared","${REQUESTS}"]`,
      ],
    },
    {
      own: { ...OWN, sandboxMode: "read-only" },
      flags: profileOf(":read-only", `filesystem={"${REQUESTS}"="write"}`),
    },
    {
      own: { ...OWN, permissionProfile: "mine" },
      flags: profileOf("mine", `filesystem={"${REQUESTS}"="write"}`),
    },
    { own: { ...OWN, permissionProfile: ":danger-full-access" }, flags: [] },
    { own: { ...OWN, sandboxMode: "danger-full-access" }, flags: [] },
    { own: null, flags: [] },
  ])(
    "adds the folder of the requests to the user's own sandbox $own",
    ({ own, flags }) => {
      expect(
        sandboxes.argumentsOf({ ...NOTHING, own, requestsFolder: REQUESTS }),
      ).toEqual(flags);
    },
  );

  it.each([
    { mode: "own", asks: [] },
    { mode: "accept-edits", asks: ASKS_THE_PERSON },
  ] as const)(
    "gives a fork its folders as a profile in the mode $mode, since Codex refuses writable roots there",
    ({ mode, asks }) => {
      const fork = {
        ...NOTHING,
        permissionMode: mode,
        requestsFolder: REQUESTS,
        isFork: true,
      };
      const folders = `filesystem={"/opt/shared"="write","${REQUESTS}"="write"}`;

      expect(sandboxes.argumentsOf(fork)).toEqual([
        ...asks,
        ...profileOf(":workspace", folders),
      ]);
      expect(
        sandboxes.argumentsOf({
          ...fork,
          own: { ...OWN, networkAccess: true },
        }),
      ).toEqual([
        ...asks,
        ...profileOf(":workspace", `${folders},network={enabled=true}`),
      ]);
    },
  );

  it.each([
    { mode: "own", base: ":workspace", reviewer: [] },
    { mode: "ask", base: ":read-only", reviewer: REVIEWED_BY_THE_PERSON },
    {
      mode: "accept-edits",
      base: ":workspace",
      reviewer: REVIEWED_BY_THE_PERSON,
    },
    { mode: "auto", base: ":workspace", reviewer: [] },
    { mode: "full-access", base: ":workspace", reviewer: [] },
  ] as const)(
    "keeps a locked folder read-only in the mode $mode, with no request that could lift it",
    ({ mode, base, reviewer }) => {
      expect(
        sandboxes.argumentsOf({
          ...NOTHING,
          permissionMode: mode,
          lockedFolder: LOCKED,
          requestsFolder: REQUESTS,
        }),
      ).toEqual([
        "-c",
        NO_REQUEST_BEYOND,
        ...reviewer,
        ...profileOf(
          base,
          `filesystem={"${LOCKED}"="read","${REQUESTS}"="write"},network={enabled=true}`,
        ),
      ]);
    },
  );

  it("does not widen the read-only sandbox of the user's settings under a lock", () => {
    expect(
      sandboxes
        .argumentsOf({
          ...NOTHING,
          lockedFolder: LOCKED,
          own: { ...OWN, sandboxMode: "read-only" },
        })
        .join(" "),
    ).toContain('extends=":read-only"');
  });
});
