import type {
  DarkTheme,
  PickThemeInput,
  Preferences,
  SetPreferenceInput,
} from "@repo/sdk";
import { DARK_THEMES } from "@repo/sdk/themes";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { preferencesQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

const overtaken = new WeakSet<SetPreferenceInput | PickThemeInput>();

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

function isDark(theme: PickThemeInput["theme"]): theme is DarkTheme {
  return DARK_THEMES.some((dark) => dark === theme);
}

function withThemePicked(
  preferences: Preferences,
  { theme }: PickThemeInput,
): Preferences {
  const modeFor = (mode: "light" | "dark") =>
    preferences.theme === "system" ? preferences.theme : mode;
  return isDark(theme)
    ? { ...preferences, darkTheme: theme, theme: modeFor("dark") }
    : { ...preferences, lightTheme: theme, theme: modeFor("light") };
}

function themePick(queryClient: QueryClient) {
  return optimisticMutation(queryClient, {
    queryKey: preferencesQuery().queryKey,
    mutationKey: orpc.preference.set.mutationKey(),
    call: (pick: PickThemeInput) => orpc.preference.pickTheme.call(pick),
    apply: withThemePicked,
    revert: (preferences, { input, before }) => {
      const name = isDark(input.theme) ? "darkTheme" : "lightTheme";
      if (preferences[name] !== input.theme) {
        overtaken.add(input);
        return preferences;
      }
      const { theme } = withThemePicked(before, input);
      return {
        ...preferences,
        [name]: before[name],
        theme: preferences.theme === theme ? before.theme : preferences.theme,
      };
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

export function usePickTheme(
  onRefused: (error: unknown, retry: () => void) => void,
): (pick: PickThemeInput) => void {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    ...themePick(queryClient),
    onError: (error: unknown, pick: PickThemeInput) => {
      if (!overtaken.has(pick)) {
        onRefused(error, () => {
          mutate(pick);
        });
      }
    },
  });
  return mutate;
}
