import { expect, it } from "vitest";

import { toolDeletionText } from "~/lib/tool-deletion";

const FILE = ".verdikt/tools/stats.sh";
const GONE = `${FILE} is deleted. This can't be undone.`;
const USE = { repoId: null, name: "stats", usedBy: [], allowedIn: [] };

it.each([
  { use: null, shown: GONE },
  { use: USE, shown: GONE },
  {
    use: { ...USE, usedBy: ["client-report"] },
    shown: `/client-report runs it and will fail. ${GONE}`,
  },
  {
    use: { ...USE, usedBy: ["client-report", "weekly"], allowedIn: ["ship"] },
    shown: `/client-report and /weekly run it and will fail. The agents of /ship can no longer use it. ${GONE}`,
  },
])("says which flows lose the tool: $shown", ({ use, shown }) => {
  expect(toolDeletionText(FILE, use)).toBe(shown);
});
