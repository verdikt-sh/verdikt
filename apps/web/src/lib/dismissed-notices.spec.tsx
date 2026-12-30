import { beforeEach, expect, it } from "vitest";

import { createDismissedNotices } from "~/lib/dismissed-notices";

const KEY = "verdikt:dismissed-test-notices";

beforeEach(() => {
  localStorage.clear();
});

it("keeps what was dismissed, the latest notice of each organisation", () => {
  const store = createDismissedNotices(KEY);
  expect(store.getState().dismissed).toEqual({});

  const { dismiss } = store.getState().actions;
  dismiss("northwind", "0.9.0");
  dismiss("contoso", "0.9.0");
  dismiss("northwind", "0.9.1");

  const kept = { northwind: "0.9.1", contoso: "0.9.0" };
  expect(store.getState().dismissed).toEqual(kept);
  expect(createDismissedNotices(KEY).getState().dismissed).toEqual(kept);
});

it.each(["not json", "3", '{"northwind":4}'])(
  "reads nothing dismissed from %s",
  (kept) => {
    localStorage.setItem(KEY, kept);

    expect(createDismissedNotices(KEY).getState().dismissed).toEqual({});
  },
);
