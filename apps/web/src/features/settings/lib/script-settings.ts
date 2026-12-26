import { settingsOf } from "~/features/settings/lib/setting";

export const SCRIPT_SETTINGS = settingsOf("scripts", {
  "trusted-repos": {
    title: "Repositories you trust",
    words: "scripts trusted revoke approval flow mcp server personal",
  },
  "write-scripts": {
    title: "Add scripts to a repository",
    words:
      "write launch.sh teardown.sh VERDIKT_PORT port example template worktree",
  },
});
