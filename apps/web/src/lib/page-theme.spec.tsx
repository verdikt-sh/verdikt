import type { Preferences } from "@repo/sdk";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

import { preferencesQuery } from "~/lib/host-queries";
import { followChosenThemes, themeOfPage } from "~/lib/page-theme";

const { dataset, classList } = document.documentElement;

afterEach(() => {
  delete dataset.lightTheme;
  delete dataset.darkTheme;
  classList.remove("dark");
});

function choose(queryClient: QueryClient, choice: Partial<Preferences>) {
  queryClient.setQueryData(preferencesQuery().queryKey, (kept) => ({
    ...(kept as Preferences),
    ...choice,
  }));
}

it("shows Light or Dark on a page no one named a theme on", () => {
  expect(themeOfPage()).toBe("light");

  classList.add("dark");

  expect(themeOfPage()).toBe("dark");
});

it("puts the themes chosen on the page as soon as they are, and back when the save is refused", async () => {
  const queryClient = new QueryClient();
  const stop = followChosenThemes(queryClient);
  expect(dataset.lightTheme).toBeUndefined();

  choose(queryClient, { lightTheme: "paper", darkTheme: "nord" });
  await vi.waitFor(() => {
    expect(themeOfPage()).toBe("paper");
  });
  classList.add("dark");
  expect(themeOfPage()).toBe("nord");

  choose(queryClient, { darkTheme: "ember" });
  await vi.waitFor(() => {
    expect(themeOfPage()).toBe("ember");
  });
  choose(queryClient, { darkTheme: "nord" });
  await vi.waitFor(() => {
    expect(themeOfPage()).toBe("nord");
  });
  stop();
});
