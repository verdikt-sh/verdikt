import { createORPCClient } from "@orpc/client";
import type { Client } from "@orpc/client";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { DOCUMENT_FRAME_URL } from "@repo/sdk/electron-bridge";
import type { HostClient } from "@repo/sdk/electron-client";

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

export function fakeHostClient(overrides: FakeHostOverrides = {}): HostClient {
  return createORPCClient<HostClient>({
    call: async (path, input, { signal }) => {
      const procedure = overrideAt(overrides, path);
      if (typeof procedure !== "function") {
        return pending(signal);
      }
      const output: unknown = await Reflect.apply(procedure, undefined, [
        input,
      ]);
      return output;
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
    onAppLink: () => unsubscribe,
    onNotification: () => unsubscribe,
    onQuitRequest: () => unsubscribe,
    answerQuit: () => undefined,
    typingReady: () => undefined,
    hostFullScreen: () => false,
    onFullScreenChange: () => unsubscribe,
    openHostTerminal: () => pending(),
    attachHostTerminal: () => pending(),
    ...exports,
  };
}
