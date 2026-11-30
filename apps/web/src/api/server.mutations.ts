import type {
  AcceptAccessLinkInput,
  ConnectServerInput,
  DeviceList,
  MemberInput,
  MemberList,
  OpenedAccessLink,
  RenameAccountInput,
  RevokeAccessLinkInput,
  SignOutDeviceInput,
} from "@repo/sdk";
import type { AccessAppLink } from "@repo/sdk/electron-bridge";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { orpc } from "~/lib/host";
import {
  accessLinkQuery,
  devicesQuery,
  invalidateServerState,
  membersQuery,
} from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type CheckOptions = { onError?: (error: unknown) => void };

export function useConnect() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.server.connect.mutationKey(),
    mutationFn: (input: ConnectServerInput) => orpc.server.connect.call(input),
    onSettled: () => invalidateServerState(queryClient),
  });
}

export function useCheckServer(showsChecking: boolean) {
  const queryClient = useQueryClient();
  const mutations = queryClient.getMutationCache();
  const checking = useSyncExternalStore(
    (onChange) => mutations.subscribe(onChange),
    () =>
      showsChecking &&
      queryClient.isMutating({
        mutationKey: orpc.server.check.mutationKey(),
      }) > 0,
  );
  const { mutate } = useMutation({
    mutationKey: orpc.server.check.mutationKey(),
    mutationFn: () => orpc.server.check.call(),
    onSettled: () =>
      Promise.all([
        invalidateServerState(queryClient),
        queryClient.invalidateQueries({ queryKey: devicesQuery().queryKey }),
        queryClient.invalidateQueries({ queryKey: membersQuery().queryKey }),
      ]),
  });
  return {
    checking,
    check: (options?: CheckOptions): void => {
      if (
        queryClient.isMutating({
          mutationKey: orpc.server.check.mutationKey(),
        }) > 0
      ) {
        return;
      }
      mutate(undefined, options);
    },
  };
}

export function useSignOutDevice() {
  const queryClient = useQueryClient();
  const write = optimisticMutation(queryClient, {
    queryKey: devicesQuery().queryKey,
    mutationKey: orpc.server.signOutDevice.mutationKey(),
    call: (input: SignOutDeviceInput) => orpc.server.signOutDevice.call(input),
    apply: (list: DeviceList, input) => ({
      devices: list.devices.filter(({ id }) => id !== input.deviceId),
    }),
    revert: (list, { input, before }) => ({
      devices: before.devices.filter(
        ({ id }) =>
          id === input.deviceId || list.devices.some((kept) => kept.id === id),
      ),
    }),
  });
  return useMutation({
    ...write,
    onSettled: () => {
      write.onSettled();
      void invalidateServerState(queryClient);
    },
  });
}

export function useOpenAccessLink() {
  const queryClient = useQueryClient();
  return async (link: AccessAppLink): Promise<OpenedAccessLink> => {
    const opened = await orpc.server.openAccessLink.call({
      kind: link.kind,
      server: link.server,
      token: link.token,
    });
    await queryClient.resetQueries({ queryKey: accessLinkQuery().queryKey });
    return opened;
  };
}

export function useRenameAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.server.renameAccount.mutationKey(),
    mutationFn: (input: RenameAccountInput) =>
      orpc.server.renameAccount.call(input),
    onSettled: () =>
      Promise.all([
        invalidateServerState(queryClient),
        queryClient.invalidateQueries({ queryKey: membersQuery().queryKey }),
      ]),
  });
}

export function useAcceptAccessLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.server.acceptAccessLink.mutationKey(),
    mutationFn: (input: AcceptAccessLinkInput) =>
      orpc.server.acceptAccessLink.call(input),
    gcTime: 0,
    onSettled: () =>
      Promise.all([
        invalidateServerState(queryClient),
        queryClient.invalidateQueries({
          queryKey: accessLinkQuery().queryKey,
        }),
      ]),
  });
}

export function useDismissAccessLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.server.dismissAccessLink.mutationKey(),
    mutationFn: () => orpc.server.dismissAccessLink.call(),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: accessLinkQuery().queryKey }),
  });
}

export function useRemoveMember() {
  const queryClient = useQueryClient();
  const write = optimisticMutation(queryClient, {
    queryKey: membersQuery().queryKey,
    mutationKey: orpc.server.removeMember.mutationKey(),
    call: (input: MemberInput) => orpc.server.removeMember.call(input),
    apply: (list: MemberList, input) => ({
      members: list.members.filter(({ id }) => id !== input.memberId),
    }),
    revert: (list, { input, before }) => ({
      members: before.members.filter(
        ({ id }) =>
          id === input.memberId || list.members.some((kept) => kept.id === id),
      ),
    }),
  });
  return useMutation({
    ...write,
    onSettled: () => {
      write.onSettled();
      void invalidateServerState(queryClient);
    },
  });
}

export function useResetMemberPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.server.resetMemberPassword.mutationKey(),
    mutationFn: (input: MemberInput) =>
      orpc.server.resetMemberPassword.call(input),
    onSettled: () =>
      Promise.all([
        invalidateServerState(queryClient),
        queryClient.invalidateQueries({ queryKey: membersQuery().queryKey }),
      ]),
  });
}

export function useCreateInvitationLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.server.createInvitationLink.mutationKey(),
    mutationFn: () => orpc.server.createInvitationLink.call(),
    gcTime: 0,
    onSettled: () => invalidateServerState(queryClient),
  });
}

export function useCreateResetLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.server.createResetLink.mutationKey(),
    mutationFn: (input: MemberInput) => orpc.server.createResetLink.call(input),
    gcTime: 0,
    onSettled: () => invalidateServerState(queryClient),
  });
}

export function useRevokeAccessLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.server.revokeAccessLink.mutationKey(),
    mutationFn: (input: RevokeAccessLinkInput) =>
      orpc.server.revokeAccessLink.call(input),
    onSettled: () => invalidateServerState(queryClient),
  });
}
