import type { Preferences } from "@repo/sdk";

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
  notifyReplyFinished: true,
  notifyNeedsYou: true,
  notifyFlows: true,
  notifyComments: true,
  notifyStorage: true,
  notificationSound: true,
  reportWriter: "claude",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  shortcuts: {},
  currentOrganisation: null,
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
