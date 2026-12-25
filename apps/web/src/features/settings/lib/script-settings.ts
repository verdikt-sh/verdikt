import { settingsOf } from "~/features/settings/lib/setting";

export const SCRIPT_SETTINGS = settingsOf("scripts", {
  "trusted-repos": {
    title: "Repositories you trust",
    words: "scripts trusted revoke approval flow mcp server personal",
  },
  "write-scripts": {
    title: "Write your own",
    words: "script launch.sh teardown.sh VERDIKT_PORT port template worktree",
  },
});
