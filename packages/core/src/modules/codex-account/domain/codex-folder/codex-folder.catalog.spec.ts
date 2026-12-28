import { CODEX_FOLDER_LAYOUT } from "@repo/core/modules/codex-account/domain/codex-folder/codex-folder.catalog";
import { describe, expect, it } from "vitest";

describe("CODEX_FOLDER_LAYOUT", () => {
  it.each(["auth.json", "history.jsonl", "state_5.sqlite", "log", "sessions"])(
    "never shares %s between two accounts",
    (item) => {
      expect(CODEX_FOLDER_LAYOUT.links).not.toContain(item);
      expect(CODEX_FOLDER_LAYOUT.copies).not.toContain(item);
    },
  );
});
