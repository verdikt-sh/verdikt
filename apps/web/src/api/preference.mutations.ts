import type { Preferences, SetPreferenceInput } from "@repo/sdk";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { preferencesQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

const overtaken = new WeakSet<SetPreferenceInput>();

function preferenceWrite(queryClient: QueryClient) {
  return optimisticMutation(queryClient, {
    queryKey: preferencesQuery().queryKey,
    mutationKey: orpc.preference.set.mutationKey(),
    call: (choice: SetPreferenceInput) => orpc.preference.set.call(choice),
    apply: (preferences: Preferences, choice) => ({
      ...preferences,
      [choice.name]: choice.value,
    }),
    revert: (preferences, { input, before }) => {
      if (preferences[input.name] !== input.value) {
        overtaken.add(input);
        return preferences;
      }
      return { ...preferences, [input.name]: before[input.name] };
    },
  });
}

export function useSetPreference() {
  const queryClient = useQueryClient();
  return useMutation(preferenceWrite(queryClient));
}

export function useSavePreference(
  onRefused: (error: unknown, retry: () => void) => void,
): (choice: SetPreferenceInput) => void {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    ...preferenceWrite(queryClient),
    onError: (error: unknown, choice: SetPreferenceInput) => {
      if (!overtaken.has(choice)) {
        onRefused(error, () => {
          mutate(choice);
        });
      }
    },
  });
  return mutate;
}
