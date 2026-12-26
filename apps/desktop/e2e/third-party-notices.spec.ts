import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { PACKAGED_TAG, packagedResources } from "./launch-app.js";

const executable = process.env.VERDIKT_E2E_EXECUTABLE;

test.skip(executable === undefined, "only a packaged app has the notices");

test(
  "the packaged app carries the notices of what it ships",
  { tag: PACKAGED_TAG },
  async () => {
    const notices = await readFile(
      join(packagedResources(), "THIRD_PARTY_NOTICES.txt"),
      "utf8",
    );
    expect(notices).toContain("@fontsource-variable/inter@");
    expect(notices).toContain("SIL OPEN FONT LICENSE");
    expect(notices).toContain("zod@");
    expect(notices).toContain("better-sqlite3@");
    expect(notices).toContain("https://github.com/nordtheme/nord");
  },
);
