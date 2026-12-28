import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

type Violation = Awaited<
  ReturnType<AxeBuilder["analyze"]>
>["violations"][number];

export type AccessibilityScanOptions = {
  electron?: boolean;
};

const WCAG_22_AA_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
];

function describeViolation(violation: Violation): string {
  const impact = violation.impact ?? "unknown impact";
  const targets = violation.nodes
    .map((node) => node.target.map(String).join(" >> "))
    .join(", ");
  return `${violation.id} (${impact}): ${violation.help} on ${targets}, see ${violation.helpUrl}`;
}

async function settleFiniteAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.timeline instanceof DocumentTimeline &&
          animation.effect?.getComputedTiming().endTime !==
            Number.POSITIVE_INFINITY,
      );
    await Promise.allSettled(finite.map(({ finished }) => finished));
  });
}

export async function expectNoAccessibilityViolations(
  page: Page,
  options: AccessibilityScanOptions = {},
): Promise<void> {
  await settleFiniteAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(WCAG_22_AA_TAGS)
    .setLegacyMode(options.electron ?? false)
    .analyze();
  expect(
    results.violations.map(describeViolation),
    `axe found WCAG 2.2 A/AA violations on ${page.url()}`,
  ).toEqual([]);
}
