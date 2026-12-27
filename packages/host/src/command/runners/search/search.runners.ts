import type { RunnersOf } from "@repo/host/command/command-plan";
import { SearchRunner } from "@repo/host/command/runners/search/search.runner";

export const searchRunners: RunnersOf<"search"> = {
  search: new SearchRunner(),
};
