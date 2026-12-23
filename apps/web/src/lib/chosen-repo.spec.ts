import { expect, it } from "vitest";

import { chosenRepoOf, keptRepoOf, repoOfFlow } from "~/lib/chosen-repo";

const PLATFORM = {
  id: "0190a4c0-0000-7000-8000-0000000000aa",
  name: "platform",
};
const WIDGET = { id: "0190a4c0-0000-7000-8000-0000000000bb", name: "widget" };

it("chooses the repo used last", () => {
  expect(chosenRepoOf([PLATFORM, WIDGET], WIDGET.id)).toBe(WIDGET);
});

it("chooses the first repo when none was used last, or the last one is gone", () => {
  expect(chosenRepoOf([PLATFORM, WIDGET], null)).toBe(PLATFORM);
  expect(
    chosenRepoOf([PLATFORM, WIDGET], "0190a4c0-0000-7000-8000-0000000000ff"),
  ).toBe(PLATFORM);
});

it("keeps no repo in place of one that was disconnected, and never another", () => {
  const gone = "0190a4c0-0000-7000-8000-0000000000ff";

  expect(
    keptRepoOf([PLATFORM, WIDGET], { named: gone, lastRepo: WIDGET.id }),
  ).toBeNull();
  expect(
    keptRepoOf([PLATFORM, WIDGET], { named: "", lastRepo: gone }),
  ).toBeNull();
  expect(
    keptRepoOf([PLATFORM, WIDGET], { named: WIDGET.id, lastRepo: null }),
  ).toBe(WIDGET);
  expect(keptRepoOf([PLATFORM, WIDGET], { named: "", lastRepo: null })).toBe(
    PLATFORM,
  );
});

it("chooses no repo when there is none", () => {
  expect(chosenRepoOf([], WIDGET.id)).toBeNull();
});

it("finds the repo a project flow lives in, and none for a flow of no known repo", () => {
  const repos = [
    { ...PLATFORM, root: "/code/platform" },
    { ...WIDGET, root: "/code/platform-widget" },
  ];

  expect(repoOfFlow(repos, "project:/code/platform-widget:ship")).toBe(
    repos[1],
  );
  expect(repoOfFlow(repos, "project:/code/gone:ship")).toBeNull();
  expect(repoOfFlow(repos, "personal::ship")).toBeNull();
  expect(repoOfFlow(repos, "")).toBeNull();
});
