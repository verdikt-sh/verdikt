import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import {
  isolatedVitest,
  testSuites,
} from "../../scripts/test-env/vitest-options.mts";

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    conditions: ["source"],
    alias: [{ find: /^~\/(.*)$/, replacement: `${resolve(root, "src")}/$1` }],
  },
  ssr: {
    resolve: {
      conditions: ["source"],
    },
  },
  test: {
    ...isolatedVitest(["reflect-metadata"]),
    fsModuleCachePath: fileURLToPath(
      new URL("node_modules/.vitest-cache", import.meta.url),
    ),
    ...testSuites({
      unit: ["src/**/*.spec.ts"],
      integration: [
        "test/**/*.e2e.spec.ts",
        "src/blob-store/adapters/blob-store/gcs-blob-store-contract.adapter.spec.ts",
        "src/blob-store/adapters/blob-store/s3-blob-store-contract.adapter.spec.ts",
        "src/conversations/commands/append-conversation-chunk/append-conversation-chunk.command-handler.spec.ts",
        "src/conversations/commands/delete-conversation-copies/delete-conversation-copies.command-handler.spec.ts",
        "src/conversations/database/conversation-copy.repository.spec.ts",
        "src/documents/database/document-settings.repository.spec.ts",
        "src/load/commands/store-load-hours/store-load-hours.command-handler.spec.ts",
        "src/load/commands/share-load/share-load.command-handler.spec.ts",
        "src/load/database/member-load-hour.repository.spec.ts",
        "src/skill-uses/commands/append-skill-uses/append-skill-uses.command-handler.spec.ts",
        "src/skill-uses/database/skill-use.repository.spec.ts",
        "src/skill-uses/database/flow-step-start.repository.spec.ts",
        "src/skill-uses/commands/append-flow-step-starts/append-flow-step-starts.command-handler.spec.ts",
        "src/frictions/commands/report-frictions/report-frictions.command-handler.spec.ts",
        "src/frictions/database/friction.repository.spec.ts",
        "src/insights/queries/**/*.query-handler.spec.ts",
        "src/sending/sending.spec.ts",
        "src/storage/commands/**/*.command-handler.spec.ts",
        "src/storage/queries/**/*.query-handler.spec.ts",
        "src/storage/storage-hold.service.spec.ts",
        "src/storage/stored-kinds.spec.ts",
        "src/sync/stored-content.service.spec.ts",
        "src/sync/database/shared-content.repository.spec.ts",
        "src/sync/database/sync.repository.spec.ts",
        "src/sync/adapters/change-feed/change-feed-contract.adapter.spec.ts",
      ],
      perf: ["test/boot-budget.spec.ts"],
    }),
    server: { deps: { inline: [/@modelcontextprotocol/, /eventsource/] } },
    hookTimeout: 180_000,
    testTimeout: 60_000,
  },
});
