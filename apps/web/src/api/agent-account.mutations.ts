import type {
  AgentAccountInput,
  AgentAccountOverviewSnapshot,
  ChangeSpaceAccountInput,
  ChooseSessionAccountInput,
  EnterAccountCodeInput,
  SpaceAccount,
  SpaceChangeInput,
} from "@repo/sdk/agent-account";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { agentAccountsQuery } from "~/lib/agent-accounts-query";
import { orpc } from "~/lib/host";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type Snapshot = AgentAccountOverviewSnapshot;

type Failed = (error: unknown) => void;

type AgentSpace = Pick<SpaceAccount, "provider" | "spaceId">;

function isOf(space: SpaceAccount, { spaceId, provider }: AgentSpace): boolean {
  return space.spaceId === spaceId && space.provider === provider;
}

function withSpaceAccount(
  snapshot: Snapshot,
  { accountId, ...place }: SpaceAccount,
): Snapshot {
  const { overview } = snapshot;
  return {
    ...snapshot,
    overview: {
      ...overview,
      spaces: overview.spaces.map((space) =>
        isOf(space, place) ? { ...space, accountId } : space,
      ),
    },
  };
}

function boundIn({ overview }: Snapshot, place: AgentSpace): string | null {
  return overview.spaces.find((space) => isOf(space, place))?.accountId ?? null;
}

function agentOf({ overview }: Snapshot, accountId: string): string | null {
  return overview.accounts.find(({ id }) => id === accountId)?.provider ?? null;
}

function withAccountBack(
  { overview, ...snapshot }: Snapshot,
  { accountId, before }: { accountId: string; before: Snapshot },
): Snapshot {
  return {
    ...snapshot,
    overview: {
      ...overview,
      accounts: [
        ...overview.accounts,
        ...before.overview.accounts.filter(({ id }) => id === accountId),
      ],
      spaces: overview.spaces.map((space) =>
        space.accountId === null
          ? { ...space, accountId: boundIn(before, space) }
          : space,
      ),
    },
  };
}

export function useChangeSpaceAccount(onFailed: Failed) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: agentAccountsQuery().queryKey,
      mutationKey: orpc.agentAccount.changeSpaceAccount.mutationKey(),
      serializedBy: ({ spaceId }) => spaceId,
      call: (input: ChangeSpaceAccountInput) =>
        orpc.agentAccount.changeSpaceAccount.call(input),
      apply: (snapshot: Snapshot, { spaceId, accountId }) => {
        const provider = agentOf(snapshot, accountId);
        return provider === null
          ? snapshot
          : withSpaceAccount(snapshot, { spaceId, provider, accountId });
      },
      revert: (snapshot, { input: { spaceId, accountId }, before }) => {
        const provider = agentOf(before, accountId);
        if (provider === null) {
          return snapshot;
        }
        const place = { spaceId, provider };
        return boundIn(snapshot, place) === accountId
          ? withSpaceAccount(snapshot, {
              ...place,
              accountId: boundIn(before, place),
            })
          : snapshot;
      },
    }),
    onError: onFailed,
  });
}

export function useSpaceChangeFacts() {
  return useMutation({
    mutationKey: orpc.agentAccount.changeFacts.mutationKey(),
    mutationFn: (input: SpaceChangeInput) =>
      orpc.agentAccount.changeFacts.call(input),
    gcTime: 0,
  });
}

export function useRemoveAccount(onFailed: Failed) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: agentAccountsQuery().queryKey,
      mutationKey: orpc.agentAccount.remove.mutationKey(),
      call: (input: AgentAccountInput) => orpc.agentAccount.remove.call(input),
      apply: (snapshot: Snapshot, { accountId }) => ({
        ...snapshot,
        overview: {
          ...snapshot.overview,
          accounts: snapshot.overview.accounts.filter(
            ({ id }) => id !== accountId,
          ),
          spaces: snapshot.overview.spaces.map((space) =>
            space.accountId === accountId
              ? { ...space, accountId: null }
              : space,
          ),
        },
      }),
      revert: (snapshot, { input: { accountId }, before }) =>
        withAccountBack(snapshot, { accountId, before }),
    }),
    onError: onFailed,
  });
}

export function useChooseSessionAccount(onFailed: Failed) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: agentAccountsQuery().queryKey,
      mutationKey: orpc.agentAccount.chooseForSession.mutationKey(),
      serializedBy: ({ sessionId }) => sessionId,
      call: (input: ChooseSessionAccountInput) =>
        orpc.agentAccount.chooseForSession.call(input),
      apply: (snapshot: Snapshot, { sessionId, accountId }) => ({
        ...snapshot,
        overview: {
          ...snapshot.overview,
          sessions: snapshot.overview.sessions.map((session) =>
            session.sessionId === sessionId
              ? { ...session, nextAccountId: accountId, choice: null }
              : session,
          ),
        },
      }),
      revert: (snapshot, { input: { sessionId }, before }) => ({
        ...snapshot,
        overview: {
          ...snapshot.overview,
          sessions: snapshot.overview.sessions.map((session) =>
            session.sessionId === sessionId
              ? (before.overview.sessions.find(
                  (one) => one.sessionId === sessionId,
                ) ?? session)
              : session,
          ),
        },
      }),
    }),
    onError: onFailed,
  });
}

export function useEnterAccountCode() {
  return useMutation({
    mutationKey: orpc.agentAccount.enterCode.mutationKey(),
    mutationFn: (input: EnterAccountCodeInput) =>
      orpc.agentAccount.enterCode.call(input),
    gcTime: 0,
  });
}
