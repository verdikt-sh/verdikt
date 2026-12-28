import type { Preferences, Server } from "@repo/sdk";

export const NORTHWIND_ID = "0193f5a0-7c1e-7a00-8000-000000000001";

const PREFERENCES: Preferences = {
  theme: "system",
  lightTheme: "light",
  darkTheme: "dark",
  firstLaunch: "done",
  lastRepo: null,
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
  agent: null,
  defaultAgent: null,
  agentChoices: {},
  notifyReplyFinished: true,
  notifyNeedsYou: true,
  notifyFlows: true,
  notifyComments: true,
  notifyStorage: true,
  notificationSound: true,
  reportWriter: "agent",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  shortcuts: {},
  currentOrganisation: null,
};

export const CONNECTED_TO_NORTHWIND: Server = {
  connections: [
    {
      orgId: NORTHWIND_ID,
      organisation: { name: "Northwind" },
      server: {
        origin: "https://verdikt.northwind.dev",
        host: "verdikt.northwind.dev",
      },
      account: { email: "ada@northwind.dev", role: "member", name: null },
      link: "reachable",
      incompatibility: null,
      copiesConversations: true,
      deletesConversations: true,
      membersReadInsights: true,
    },
  ],
  shown: NORTHWIND_ID,
};

export function preferencesShowing(orgId: string | null): Preferences {
  return { ...PREFERENCES, currentOrganisation: orgId };
}

export const SHOWING_NORTHWIND = preferencesShowing(NORTHWIND_ID);

export function serverWith<Connection extends object>(
  connection: Connection | null,
  shown: string | null = connection === null ? null : NORTHWIND_ID,
): {
  connections: (Connection & { orgId: string })[];
  shown: string | null;
} {
  return {
    connections:
      connection === null ? [] : [{ orgId: NORTHWIND_ID, ...connection }],
    shown,
  };
}
