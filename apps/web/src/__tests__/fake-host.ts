import { createORPCClient } from "@orpc/client";
import type { Client } from "@orpc/client";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { DOCUMENT_FRAME_URL } from "@repo/sdk/electron-bridge";
import type { HostClient } from "@repo/sdk/electron-client";

import { AGENTS, CLAUDE } from "~/__tests__/agents";
import type * as Host from "~/lib/host";

type HostModule = typeof Host;

export type FakeHostOverrides<Router = HostClient> = {
  [Key in keyof Router]?: Router[Key] extends Client<
    infer _Context,
    infer Input,
    infer Output,
    infer _Error
  >
    ? (input: Input) => Promise<Output>
    : FakeHostOverrides<Router[Key]>;
};

const EVERY_HOST: FakeHostOverrides = {
  agentProvider: { list: () => Promise.resolve({ agents: AGENTS }) },
  problemReport: { writer: () => Promise.resolve({ agent: CLAUDE.id }) },
};

function pending(signal?: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal?.addEventListener("abort", () => {
      reject(signal.reason);
    });
  });
}

function unsubscribe(): void {
  return undefined;
}

function overrideAt(
  overrides: FakeHostOverrides,
  path: readonly string[],
): unknown {
  let node: unknown = overrides;
  for (const key of path) {
    node =
      typeof node === "object" && node !== null
        ? Reflect.get(node, key)
        : undefined;
  }
  return node;
}

function connectedOrgIds(server: object): unknown[] {
  const connections: unknown = Reflect.get(server, "connections");
  if (!Array.isArray(connections)) {
    return [];
  }
  return connections.map((connection: unknown): unknown =>
    typeof connection === "object" && connection !== null
      ? Reflect.get(connection, "orgId")
      : null,
  );
}

async function withShown(
  overrides: FakeHostOverrides,
  server: unknown,
): Promise<unknown> {
  if (typeof server !== "object" || server === null || "shown" in server) {
    return server;
  }
  const preferences = overrideAt(overrides, ["preference", "get"]);
  const chosen: unknown =
    typeof preferences === "function"
      ? Reflect.get(
          (await Reflect.apply(preferences, undefined, [undefined])) ?? {},
          "currentOrganisation",
        )
      : null;
  const shown =
    typeof chosen === "string" && connectedOrgIds(server).includes(chosen)
      ? chosen
      : null;
  return { ...server, shown };
}

export function fakeHostClient(overrides: FakeHostOverrides = {}): HostClient {
  return createORPCClient<HostClient>({
    call: async (path, input, { signal }) => {
      const procedure =
        overrideAt(overrides, path) ?? overrideAt(EVERY_HOST, path);
      if (typeof procedure !== "function") {
        return pending(signal);
      }
      const watches = path.at(-1)?.startsWith("watch") === true;
      const output: unknown = await Reflect.apply(
        procedure,
        undefined,
        watches ? [input, { signal }] : [input],
      );
      return path.join(".") === "server.get"
        ? withShown(overrides, output)
        : output;
    },
  });
}

export function fakeHost(
  overrides: FakeHostOverrides = {},
  exports: Partial<HostModule> = {},
): HostModule {
  return {
    hostAvailable: true,
    hostPlatform: "darwin",
    documentFrameUrl: DOCUMENT_FRAME_URL,
    orpc: createTanstackQueryUtils(fakeHostClient(overrides)),
    onHostReconnect: () => unsubscribe,
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => unsubscribe,
    restartHost: () => undefined,
    onShortcut: () => unsubscribe,
    chooseShortcut: () => undefined,
    recordShortcut: () => undefined,
    onShortcutPress: () => unsubscribe,
    onAppLink: () => unsubscribe,
    onProblemReportAsk: () => unsubscribe,
    onNotification: () => unsubscribe,
    onQuitRequest: () => unsubscribe,
    answerQuit: () => undefined,
    typingReady: () => undefined,
    hostFullScreen: () => false,
    onFullScreenChange: () => unsubscribe,
    requestUpdate: () => undefined,
    updateReady: () => null,
    onUpdateReady: () => unsubscribe,
    installUpdate: () => undefined,
    updateBlocked: () => null,
    onUpdateBlocked: () => unsubscribe,
    moveToApplications: () => undefined,
    onUpdateCheck: () => unsubscribe,
    openHostTerminal: () => pending(),
    attachHostTerminal: () => pending(),
    ...exports,
  };
}
