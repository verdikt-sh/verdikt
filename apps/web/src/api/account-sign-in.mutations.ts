import type {
  AccountSignInChange,
  AgentAccountOverviewSnapshot,
} from "@repo/sdk/agent-account";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";

import {
  type AccountSignIn,
  newAccountKeyOf,
  type SignInFailure,
  useAccountSignInActions,
} from "~/hooks/use-account-sign-ins";
import { agentAccountsQuery } from "~/lib/agent-accounts-query";
import { orpc } from "~/lib/host";

type Heard = {
  onLink?: (url: string) => void;
  onSignedIn?: (accountId: string) => void;
};

export type SignInPlace = { key: string; agent: string };

type Run = SignInPlace & {
  signal: AbortSignal;
  store: ReturnType<typeof useAccountSignInActions>;
  queryClient: QueryClient;
  heard: Heard;
};

type SignedIn = Extract<AccountSignInChange, { kind: "signed-in" }>;

type FailedReason = Extract<AccountSignInChange, { kind: "failed" }>["reason"];

const OPENING: AccountSignIn = { accountId: null, link: null, failure: null };

const FAILURE_CODES = {
  exited: "ACCOUNT.SIGN_IN_FAILED",
  "timed-out": "ACCOUNT.SIGN_IN_FAILED",
  "not-signed-in": "ACCOUNT.SIGN_IN_FAILED",
  "already-listed": "ACCOUNT.ALREADY_LISTED",
  "other-account": "ACCOUNT.OTHER_SIGNED_IN",
} as const satisfies Record<FailedReason, SignInFailure["code"]>;

const UNFINISHED: SignInFailure = {
  code: "ACCOUNT.SIGN_IN_FAILED",
  email: null,
};

const running = new Map<string, AbortController>();

function takeOver(key: string): AbortSignal {
  running.get(key)?.abort();
  const controller = new AbortController();
  running.set(key, controller);
  return controller.signal;
}

function showSignedIn(
  { queryClient, agent }: Run,
  { accountId, email }: SignedIn,
): void {
  queryClient.setQueryData<AgentAccountOverviewSnapshot>(
    agentAccountsQuery().queryKey,
    (kept) => {
      if (kept === undefined) {
        return kept;
      }
      const { accounts } = kept.overview;
      const before = accounts.find(({ id }) => id === accountId);
      const signedIn = {
        id: accountId,
        provider: agent,
        own: false,
        plan: null,
        ...before,
        email: email ?? before?.email ?? null,
        state: "signed-in" as const,
        signingIn: false,
      };
      return {
        ...kept,
        overview: {
          ...kept.overview,
          accounts:
            before === undefined
              ? [...accounts, signedIn]
              : accounts.map((one) => (one.id === accountId ? signedIn : one)),
        },
      };
    },
  );
}

async function follow(accountId: string, run: Run): Promise<void> {
  const { key, signal, store, heard } = run;
  const changes = await orpc.agentAccount.watchSignIn.call(
    { accountId },
    { signal },
  );
  let opened = false;
  for await (const change of changes) {
    if (signal.aborted) {
      return;
    }
    switch (change.kind) {
      case "started": {
        break;
      }
      case "link": {
        const { url, manualUrl } = change;
        store.change(key, { link: { url, manualUrl } });
        if (!opened && !change.opened) {
          opened = true;
          heard.onLink?.(url);
        }
        break;
      }
      case "signed-in": {
        showSignedIn(run, change);
        store.drop(key);
        heard.onSignedIn?.(change.accountId);
        return;
      }
      case "failed": {
        store.change(key, {
          failure: { code: FAILURE_CODES[change.reason], email: change.email },
        });
        return;
      }
      case "cancelled": {
        store.drop(key);
        return;
      }
    }
  }
  if (!signal.aborted) {
    store.change(key, { failure: UNFINISHED });
  }
}

function failed(error: unknown, { key, signal, store }: Run): void {
  if (signal.aborted) {
    return;
  }
  console.error("Verdikt lost a sign-in.", error);
  store.change(key, {
    failure: { code: exceptionCodeOf(error) ?? UNFINISHED.code, email: null },
  });
}

async function callOff(accountId: string): Promise<void> {
  try {
    await orpc.agentAccount.cancelSignIn.call({ accountId });
  } catch (error) {
    console.error("Verdikt could not cancel a sign-in.", error);
  }
}

async function start(run: Run, accountId: string | null): Promise<void> {
  if (accountId !== null) {
    await orpc.agentAccount.signIn.call({ accountId });
    if (run.signal.aborted) {
      await callOff(accountId);
      return;
    }
    await follow(accountId, run);
    return;
  }
  const added = await orpc.agentAccount.add.call({ provider: run.agent });
  if (run.signal.aborted) {
    await callOff(added.accountId);
    return;
  }
  run.store.change(run.key, { accountId: added.accountId });
  await follow(added.accountId, run);
}

export function useAccountSignInRun(): {
  begin: (place: SignInPlace, heard: Heard) => void;
  resume: (place: SignInPlace, accountId: string) => void;
  cancel: (key: string) => void;
} {
  const queryClient = useQueryClient();
  const store = useAccountSignInActions();
  const runOf = ({ key, agent }: SignInPlace, heard: Heard): Run => ({
    key,
    agent,
    heard,
    store,
    queryClient,
    signal: takeOver(key),
  });
  return {
    begin: (place, heard) => {
      const { key } = place;
      const run = runOf(place, heard);
      const accountId = key === newAccountKeyOf(place.agent) ? null : key;
      store.put(key, { ...OPENING, accountId });
      void start(run, accountId).catch((error: unknown) => {
        failed(error, run);
      });
    },
    resume: (place, accountId) => {
      const { key } = place;
      if (store.read(key) !== null) {
        return;
      }
      const run = runOf(place, {});
      store.put(key, { ...OPENING, accountId });
      void follow(accountId, run).catch((error: unknown) => {
        failed(error, run);
      });
    },
    cancel: (key) => {
      const signIn = store.read(key);
      running.get(key)?.abort();
      store.drop(key);
      if (signIn?.accountId && signIn.failure === null) {
        void callOff(signIn.accountId);
      }
    },
  };
}
