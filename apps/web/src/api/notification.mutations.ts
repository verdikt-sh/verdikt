import type {
  AddNotifierToolInput,
  ChangeNotifierToolInput,
  ChooseNotificationEventInput,
  NotificationEventName,
  NotificationPlaces,
  NotifierTool,
  NotifierToolRef,
} from "@repo/sdk/notification";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { notificationPermissionQuery } from "~/lib/host-queries";
import {
  notificationPlacesQuery,
  placeWriteKey,
  rereadSentNotifications,
} from "~/lib/notification-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type MuteRepoInput = { name: string; repoId: string; isMuted: boolean };

type ChangeSettingsInput = {
  name: string;
  settings: Omit<ChangeNotifierToolInput["settings"], "mutedRepos">;
};

type OnFailed<Input> = (error: unknown, input: Input) => void;

const THIS_DEVICE = "";

function withTool(
  places: NotificationPlaces,
  {
    name,
    change,
  }: { name: string; change: (tool: NotifierTool) => NotifierTool },
): NotificationPlaces {
  return {
    ...places,
    tools: places.tools.map((tool) =>
      tool.name === name ? change(tool) : tool,
    ),
  };
}

function toolIn(
  { tools }: NotificationPlaces,
  name: string,
): NotifierTool | undefined {
  return tools.find((tool) => tool.name === name);
}

function withItem<Item>(
  items: readonly Item[],
  { item, isIn }: { item: Item; isIn: boolean },
): Item[] {
  const others = items.filter((other) => other !== item);
  return isIn ? [...others, item] : others;
}

function eventsOf(
  places: NotificationPlaces,
  tool: string | null,
): readonly NotificationEventName[] {
  return tool === null
    ? places.deviceEvents
    : (toolIn(places, tool)?.events ?? []);
}

function withEvent(
  places: NotificationPlaces,
  { tool: name, event, isOn }: ChooseNotificationEventInput,
): NotificationPlaces {
  return name === null
    ? {
        ...places,
        deviceEvents: withItem(places.deviceEvents, {
          item: event,
          isIn: isOn,
        }),
      }
    : withTool(places, {
        name,
        change: (tool) => ({
          ...tool,
          events: withItem(tool.events, { item: event, isIn: isOn }),
        }),
      });
}

function settingsBack(
  tool: NotifierTool,
  {
    settings: { sends, answers, replies },
    before,
  }: Pick<ChangeSettingsInput, "settings"> & { before: NotifierTool },
): NotifierTool {
  return {
    ...tool,
    sends: tool.sends === sends ? before.sends : tool.sends,
    answers: tool.answers === answers ? before.answers : tool.answers,
    replies: tool.replies === replies ? before.replies : tool.replies,
  };
}

function withRepo(
  places: NotificationPlaces,
  { name, repoId, isMuted }: MuteRepoInput,
): NotificationPlaces {
  return withTool(places, {
    name,
    change: (tool) => ({
      ...tool,
      mutedRepos: withItem(tool.mutedRepos, { item: repoId, isIn: isMuted }),
    }),
  });
}

function withoutTool(
  places: NotificationPlaces,
  name: string,
): NotificationPlaces {
  const found = toolIn(places, name)?.found ?? null;
  return {
    ...places,
    tools: places.tools.filter((tool) => tool.name !== name),
    offered: found === null ? places.offered : [...places.offered, found],
  };
}

function withToolBack(
  places: NotificationPlaces,
  { name, before }: { name: string; before: NotificationPlaces },
): NotificationPlaces {
  const at = before.tools.findIndex((tool) => tool.name === name);
  const tool = before.tools[at];
  return tool === undefined || toolIn(places, name) !== undefined
    ? places
    : {
        ...places,
        tools: places.tools.toSpliced(at, 0, tool),
        offered: places.offered.filter((offered) => offered.name !== name),
      };
}

export function useSendTestNotification(onFailed: (error: unknown) => void) {
  const queryClient = useQueryClient();
  return useMutation(
    orpc.notification.test.mutationOptions({
      onSuccess: (permission) => {
        queryClient.setQueryData(
          notificationPermissionQuery().queryKey,
          permission,
        );
      },
      onError: onFailed,
    }),
  );
}

export function useOpenNotificationSettings(
  onFailed: (error: unknown) => void,
) {
  return useMutation(
    orpc.notification.openSystemSettings.mutationOptions({
      onError: onFailed,
    }),
  );
}

export function useChooseNotificationEvent(
  onFailed: OnFailed<ChooseNotificationEventInput>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: notificationPlacesQuery().queryKey,
      mutationKey: placeWriteKey(),
      serializedBy: ({ tool }: ChooseNotificationEventInput) =>
        tool ?? THIS_DEVICE,
      call: (input) => orpc.notification.choose.call(input),
      apply: withEvent,
      revert: (places, { input, before }) => {
        const { tool, event, isOn } = input;
        return eventsOf(places, tool).includes(event) === isOn
          ? withEvent(places, {
              ...input,
              isOn: eventsOf(before, tool).includes(event),
            })
          : places;
      },
    }),
    onError: onFailed,
  });
}

export function useChangeNotifierTool(onFailed: OnFailed<ChangeSettingsInput>) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: notificationPlacesQuery().queryKey,
      mutationKey: placeWriteKey(),
      serializedBy: ({ name }: ChangeSettingsInput) => name,
      call: (input) => orpc.notification.changeTool.call(input),
      apply: (places: NotificationPlaces, { name, settings }) =>
        withTool(places, {
          name,
          change: (tool) => ({
            ...tool,
            sends: settings.sends ?? tool.sends,
            answers: settings.answers ?? tool.answers,
            replies: settings.replies ?? tool.replies,
          }),
        }),
      revert: (places, { input, before }) => {
        const kept = toolIn(before, input.name);
        return kept === undefined
          ? places
          : withTool(places, {
              name: input.name,
              change: (tool) =>
                settingsBack(tool, { settings: input.settings, before: kept }),
            });
      },
    }),
    onError: onFailed,
  });
}

export function useMuteRepo(onFailed: OnFailed<MuteRepoInput>) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: notificationPlacesQuery().queryKey,
      mutationKey: placeWriteKey(),
      serializedBy: ({ name }: MuteRepoInput) => name,
      call: async ({ name }, cached: NotificationPlaces | null) => {
        const tool = cached === null ? undefined : toolIn(cached, name);
        if (tool === undefined) {
          throw new Error("The settings of this tool are not loaded.");
        }
        return orpc.notification.changeTool.call({
          name,
          settings: { mutedRepos: tool.mutedRepos },
        });
      },
      apply: withRepo,
      revert: (places, { input, before }) => {
        const isMutedIn = (at: NotificationPlaces): boolean =>
          toolIn(at, input.name)?.mutedRepos.includes(input.repoId) === true;
        return isMutedIn(places) === input.isMuted
          ? withRepo(places, { ...input, isMuted: isMutedIn(before) })
          : places;
      },
    }),
    onError: onFailed,
  });
}

export function useAddNotifierTool(onFailed: OnFailed<AddNotifierToolInput>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: placeWriteKey(),
    mutationFn: (input: AddNotifierToolInput) =>
      orpc.notification.addTool.call(input),
    onError: onFailed,
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: notificationPlacesQuery().queryKey,
        }),
        queryClient.invalidateQueries({ queryKey: orpc.tool.groups.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.tool.get.key() }),
      ]);
    },
  });
}

export function useRemoveNotifierTool(onFailed: OnFailed<NotifierToolRef>) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: notificationPlacesQuery().queryKey,
      mutationKey: placeWriteKey(),
      serializedBy: ({ name }: NotifierToolRef) => name,
      call: (input) => orpc.notification.removeTool.call(input),
      apply: (places: NotificationPlaces, { name }) =>
        withoutTool(places, name),
      revert: (places, { input, before }) =>
        withToolBack(places, { name: input.name, before }),
    }),
    onError: onFailed,
  });
}

export function useTestNotifierTool({
  onSent,
  onFailed,
}: {
  onSent: (input: NotifierToolRef) => void;
  onFailed: OnFailed<NotifierToolRef>;
}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.notification.testTool.mutationKey(),
    mutationFn: (input: NotifierToolRef) =>
      orpc.notification.testTool.call(input),
    onSuccess: (_done, input) => {
      onSent(input);
    },
    onError: onFailed,
    onSettled: () => {
      rereadSentNotifications(queryClient);
    },
  });
}
