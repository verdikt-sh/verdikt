import { expect, it, vi } from "vitest";

import { insightsSource } from "~/features/command-menu/lib/insights-source";
import type {
  MenuContext,
  MenuEffects,
  MenuItem,
} from "~/features/command-menu/lib/sources";
import { search } from "~/lib/match";

function offered(insightsOf: string | null): MenuItem[] {
  const spaces = { organisations: [], current: null, insightsOf };
  const source = insightsSource({ spaces } as unknown as MenuContext);
  return search(source, "insights").hits.map((hit) => source.present(hit));
}

it("offers the Insights of the organisation the user can read them of", async () => {
  const go = vi.fn<MenuEffects["go"]>().mockResolvedValue("navigated");
  const [item] = offered("Northwind");

  expect(item?.name.text).toBe("Insights");
  expect(item?.context?.text).toBe("Northwind");
  await item?.run({ go } as unknown as MenuEffects);
  expect(go).toHaveBeenCalledWith({ to: "/insights" });
});

it("offers nothing where the user cannot read them", () => {
  expect(offered(null)).toEqual([]);
});
