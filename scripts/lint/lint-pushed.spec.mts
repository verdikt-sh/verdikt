import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { pushedLintPlan } from "./lint-pushed.mts";

const SOURCE = "packages/core/src/modules/flow/flow.service.ts";

describe("pushedLintPlan", () => {
  test("runs the repo guards, then checks the format of and lints only the changed files", () => {
    const plan = pushedLintPlan([SOURCE, "docs/adr/0001-x.md"]);

    assert.ok(plan.includes("pnpm --silent run lint:docs"));
    assert.ok(plan.includes("pnpm --silent run lint:licenses"));
    assert.ok(
      plan.includes(
        `oxfmt --check --no-error-on-unmatched-pattern ${SOURCE} docs/adr/0001-x.md`,
      ),
    );
    assert.ok(
      plan.some(
        (command) =>
          command.startsWith("oxlint ") &&
          command.includes("packages/core/.oxlintrc.json") &&
          command.endsWith(SOURCE),
      ),
    );
    assert.ok(plan.includes("pnpm --loglevel silent lint:knip"));
    assert.ok(!plan.some((command) => command.includes("turbo run lint")));
    assert.ok(!plan.some((command) => command.includes("rule-fixtures")));
  });

  test("lints the whole repo and runs the rule tests when a rule or a lint config changed", () => {
    for (const changed of [
      "oxlint-plugins/back/core/imports-only-public-api.js",
      "packages/core/.oxlintrc.json",
      "config/oxlint/base.json",
    ]) {
      const plan = pushedLintPlan([changed]);

      assert.ok(plan.includes("pnpm --silent run test:plugins"), changed);
      assert.ok(plan.includes("pnpm --silent run lint:rule-fixtures"), changed);
      assert.ok(
        plan.includes("turbo run lint lint:root --output-logs=errors-only"),
        changed,
      );
    }
  });

  test("checks the format of the whole repo when the formatter's config changed", () => {
    assert.ok(
      pushedLintPlan([".oxfmtrc.json"]).includes(
        "pnpm --silent run format:check",
      ),
    );
  });

  test("runs only the repo guards when nothing changed", () => {
    const plan = pushedLintPlan([]);

    assert.ok(
      plan.every((command) => command.startsWith("pnpm --silent run ")),
    );
  });
});
