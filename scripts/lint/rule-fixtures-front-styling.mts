import {
  AGENT_QUERIES,
  component,
  SLICE,
  UI_BUTTON,
  type FrontFamily,
} from "./rule-fixtures-front-kit.mts";
import {
  qualityLimits,
  namedAgent,
  strayComment,
  type Sample,
} from "./rule-fixtures-kit.mts";

export function presentationComponents(site: string): Sample[] {
  const reads: Array<[string, string]> = [
    [
      `import { useQueryClient } from "@tanstack/react-query";`,
      "export { useQueryClient as useLintFixtureTaskCache };",
    ],
    [
      `import { useLintFixtureCurrentAgent } from "~/api/${AGENT_QUERIES}";`,
      "export { useLintFixtureCurrentAgent as useLintFixtureSessionAgent };",
    ],
    [
      `import { authClient } from "~/lib/auth-client";`,
      "export { authClient as lintFixtureSessionAuth };",
    ],
    [
      `import { useParams } from "@tanstack/react-router";`,
      "export { useParams as useLintFixtureWorktreeParams };",
    ],
    [
      `import { useRouter } from "@tanstack/react-router";`,
      "export { useRouter as useLintFixtureFlowRouter };",
    ],
    [
      `import { useNavigate } from "@tanstack/react-router";`,
      "export { useNavigate as useLintFixtureSessionNavigate };",
    ],
    [
      `import * as LintFixtureRouting from "@tanstack/react-router";`,
      "export const useLintFixtureTaskParams = LintFixtureRouting.useParams;",
    ],
  ];
  return reads.map(([read, handOut], index) => ({
    guards: `a root component of components/ reads server data, the session or the URL itself (case ${index})`,
    path: `${site}/components/lint-fixture-presentation-${index}.tsx`,
    source: `${read}\n\n${handOut}\n`,
    fires: ["boundaries/dependencies"],
    silent: [],
  }));
}

export function stylesheets(slice: string, site: string): Sample[] {
  const sheet = `${slice}/components/lint-fixture-styles.css`;
  return [
    {
      guards:
        "the slice stylesheet the other CSS samples reach into is itself clean",
      path: sheet,
      source: `.lint-fixture-comment-author {\n  color: var(--foreground);\n}\n`,
      silent: ["css-boundaries"],
      fires: [],
    },
    {
      guards:
        "a shared stylesheet imports a slice stylesheet by climbing to features/",
      path: `${site}/lib/lint-fixture-css-boundary.css`,
      source: `@import "../features/${SLICE}/components/lint-fixture-styles.css";\n`,
      fires: ["css-boundaries"],
      silent: [],
    },
    {
      guards: "a shared stylesheet points Tailwind's class scan at a slice",
      path: `${site}/lib/lint-fixture-css-scan.css`,
      source: `@source "../features/${SLICE}";\n`,
      fires: ["css-boundaries"],
      silent: [],
    },
    {
      guards:
        "a shared stylesheet imports a slice stylesheet through a Vite-root absolute path",
      path: `${site}/lib/lint-fixture-css-root-path.css`,
      source: `@import "/src/features/${SLICE}/components/lint-fixture-styles.css";\n`,
      fires: ["css-boundaries"],
      silent: [],
    },
    {
      guards:
        "a slice stylesheet reads the theme, so its classes can travel with a lazy chunk",
      path: `${slice}/components/lint-fixture-theme.css`,
      source: `@reference "../../../index.css";\n`,
      silent: ["css-boundaries"],
      fires: [],
    },
    {
      guards:
        "a slice stylesheet imports the app's root stylesheet, which only the theme category opens",
      path: `${slice}/components/lint-fixture-app-sheet.css`,
      source: `@import "../../../app.css";\n`,
      fires: ["css-boundaries"],
      silent: [],
    },
    {
      guards:
        "a shared stylesheet reads the theme, which only a slice stylesheet may do",
      path: `${site}/lib/lint-fixture-css-theme.css`,
      source: `@reference "../index.css";\n`,
      fires: ["css-boundaries"],
      silent: [],
    },
    {
      guards: "a stylesheet sits in a folder of src that no layer claims",
      path: `${site}/lint-fixture/lint-fixture-orphan.css`,
      source: `.lint-fixture-orphan-artefact {\n  display: block;\n}\n`,
      fires: ["css-boundaries"],
      silent: [],
    },
  ];
}

export function inlineStyles(slice: string, site: string): Sample[] {
  const body = "  return <div style={{ width: 320 }} />;";
  return [
    {
      guards: "a feature component sizes itself through the style prop",
      path: `${slice}/components/lint-fixture-inline-style.tsx`,
      source: component("LintFixtureSessionPane", body),
      fires: ["shadcn/no-inline-styles"],
      silent: [],
    },
    {
      guards:
        "the design system sizes a part through the style prop, which components/ui is not exempt from",
      path: `${site}/components/ui/lint-fixture-inline-style.tsx`,
      source: component("LintFixtureUiPane", body),
      fires: ["shadcn/no-inline-styles"],
      silent: [],
    },
  ];
}

export function arbitraryValues(slice: string, site: string): Sample[] {
  const body = `  return <div className="p-[13px]" />;`;
  return [
    {
      guards: "a feature component pads itself with a bracketed pixel value",
      path: `${slice}/components/lint-fixture-arbitrary-value.tsx`,
      source: component("LintFixtureTaskCard", body),
      fires: ["shadcn/no-arbitrary-values"],
      silent: [],
    },
    {
      guards: "components/ui may use bracketed values",
      path: `${site}/components/ui/lint-fixture-arbitrary-value.tsx`,
      source: component("LintFixtureUiCard", body),
      silent: ["shadcn/no-arbitrary-values"],
      fires: [],
    },
  ];
}

const staticClassSource = (name: string): string =>
  `${UI_BUTTON}\nexport function ${name}({ tone }: { tone: string }) {\n  return <Button className={\`gap-\${tone}\`} />;\n}\n`;

export function staticClasses(slice: string, site: string): Sample[] {
  return [
    {
      guards:
        "a feature component builds a Button class at runtime, out of Tailwind's reach",
      path: `${slice}/components/lint-fixture-dynamic-class.tsx`,
      source: staticClassSource("LintFixtureFlowAction"),
      fires: ["shadcn/require-static-classes"],
      silent: [],
    },
    {
      guards: "components/ui may build classes at runtime",
      path: `${site}/components/ui/lint-fixture-dynamic-class.tsx`,
      source: staticClassSource("LintFixtureUiAction"),
      silent: ["shadcn/require-static-classes"],
      fires: [],
    },
  ];
}

const restyleSource = (name: string): string =>
  `${UI_BUTTON}\nexport function ${name}() {\n  return <Button className="bg-primary" />;\n}\n`;

export function restyle(slice: string, site: string): Sample[] {
  return [
    {
      guards: "a feature component repaints the design-system Button",
      path: `${slice}/components/lint-fixture-restyle.tsx`,
      source: restyleSource("LintFixtureArtefactDownload"),
      fires: ["shadcn/no-restyle"],
      silent: [],
    },
    {
      guards: "components/ui may set the Button's own colours",
      path: `${site}/components/ui/lint-fixture-restyle.tsx`,
      source: restyleSource("LintFixtureUiDownload"),
      silent: ["shadcn/no-restyle"],
      fires: [],
    },
  ];
}

export function designSystemBypass(slice: string, site: string): Sample[] {
  const toast = `import { toast } from "sonner";\n\nexport const lintFixtureNotifyFlow = toast;\n`;
  return [
    {
      guards:
        "a slice raises a toast through sonner instead of ~/components/ui/sonner",
      path: `${slice}/lib/lint-fixture-sonner.ts`,
      source: toast,
      fires: ["boundaries/dependencies"],
      silent: [],
    },
    {
      guards:
        "an app entry file, which sits in no element, reaches sonner instead of ~/components/ui/sonner",
      path: `${site}/lint-fixture-entry.d.ts`,
      source: `import type { ExternalToast } from "sonner";\n\nexport type LintFixtureFlowToast = ExternalToast;\n`,
      fires: ["boundaries/dependencies"],
      silent: [],
    },
    {
      guards: "components/ui wraps sonner",
      path: `${site}/components/ui/lint-fixture-sonner.ts`,
      source: toast,
      silent: ["boundaries/dependencies"],
      fires: [],
    },
    {
      guards: "a slice draws an icon from another library than lucide-react",
      path: `${slice}/components/lint-fixture-icon.tsx`,
      source: `import { FaBell } from "react-icons/fa";\n\nexport const LintFixtureAgentBell = FaBell;\n`,
      fires: ["eslint/no-restricted-imports"],
      silent: [],
    },
    {
      guards:
        "components/ui draws an icon from another library than lucide-react",
      path: `${site}/components/ui/lint-fixture-icon.tsx`,
      source: `import { BellIcon } from "@heroicons/react/24/outline";\n\nexport const LintFixtureUiBell = BellIcon;\n`,
      fires: ["eslint/no-restricted-imports"],
      silent: [],
    },
  ];
}

const surfaceSource = (name: string): string =>
  component(
    name,
    `  return <div className="rounded-xl border bg-card p-4" />;`,
  );

export function handMadeSurfaces(slice: string, site: string): Sample[] {
  return [
    {
      guards:
        "a feature component draws a card with border, radius and background",
      path: `${slice}/components/lint-fixture-hand-made-card.tsx`,
      source: surfaceSource("LintFixtureSessionCard"),
      fires: ["verdikt-design-system/no-hand-made-surface"],
      silent: [],
    },
    {
      guards:
        "a feature component draws a badge with rounded-full and a text size",
      path: `${slice}/components/lint-fixture-hand-made-badge.tsx`,
      source: component(
        "LintFixtureTaskBadge",
        `  return <span className="rounded-full text-xs">idle</span>;`,
      ),
      fires: ["verdikt-design-system/no-hand-made-surface"],
      silent: [],
    },
    {
      guards:
        "a feature keeps a card's classes in a module constant used later as className",
      path: `${slice}/components/lint-fixture-surface-constant.tsx`,
      source: `const lintFixtureCardLook = "border rounded-lg bg-card";\n\nexport function LintFixtureWorktreeCard() {\n  return <div className={lintFixtureCardLook} />;\n}\n`,
      fires: ["verdikt-design-system/no-hand-made-surface"],
      silent: [],
    },
    {
      guards: "a feature joins a card's classes with cn outside JSX",
      path: `${slice}/lib/lint-fixture-surface-cn.ts`,
      source: `import { cn } from "cn";\n\nexport const lintFixtureCommentLook = cn("border-t rounded-md", "bg-card");\n`,
      fires: ["verdikt-design-system/no-hand-made-surface"],
      silent: [],
    },
    {
      guards:
        "a feature draws a badge with rounded-full and a font weight only",
      path: `${slice}/components/lint-fixture-hand-made-pill.tsx`,
      source: component(
        "LintFixtureFlowPill",
        `  return <span className="rounded-full font-medium">idle</span>;`,
      ),
      fires: ["verdikt-design-system/no-hand-made-surface"],
      silent: [],
    },
    {
      guards: "components/ui draws its own surfaces",
      path: `${site}/components/ui/lint-fixture-hand-made-card.tsx`,
      source: surfaceSource("LintFixtureUiCard"),
      silent: ["verdikt-design-system/no-hand-made-surface"],
      fires: [],
    },
  ];
}

const variantSource = (name: string): string =>
  `${UI_BUTTON}\nexport function ${name}({ danger }: { danger: boolean }) {\n  return <Button variant={danger ? "destructive" : "default"} />;\n}\n`;

export function conditionalVariants(slice: string, site: string): Sample[] {
  return [
    {
      guards:
        "a feature component hides a ternary inside ?? to pick a Button variant",
      path: `${slice}/components/lint-fixture-nullish-variant.tsx`,
      source: `${UI_BUTTON}\nexport function LintFixtureArchiveFlow({ variant, on }: { variant?: "ghost"; on: boolean }) {\n  return <Button variant={variant ?? (on ? "outline" : "ghost")} />;\n}\n`,
      fires: ["verdikt-design-system/no-conditional-variant"],
      silent: [],
    },
    {
      guards:
        "a feature component picks a Button variant inline with a ternary",
      path: `${slice}/components/lint-fixture-conditional-variant.tsx`,
      source: variantSource("LintFixtureStopFlow"),
      fires: ["verdikt-design-system/no-conditional-variant"],
      silent: [],
    },
    {
      guards: "components/ui picks variants inline",
      path: `${site}/components/ui/lint-fixture-conditional-variant.tsx`,
      source: variantSource("LintFixtureUiStop"),
      silent: ["verdikt-design-system/no-conditional-variant"],
      fires: [],
    },
  ];
}

const unknownClassSource = (name: string): string =>
  component(name, `  return <div className="rounded-huge" />;`);

export function unknownClasses(slice: string, site: string): Sample[] {
  return [
    {
      guards: "a feature component uses a class Tailwind does not generate",
      path: `${slice}/components/lint-fixture-unknown-class.tsx`,
      source: unknownClassSource("LintFixtureArtefactFrame"),
      fires: ["shadcn/no-unknown-classes"],
      silent: [],
    },
    {
      guards:
        "components/ui uses a class Tailwind does not generate, which it is not exempt from",
      path: `${site}/components/ui/lint-fixture-unknown-class.tsx`,
      source: unknownClassSource("LintFixtureUiFrame"),
      fires: ["shadcn/no-unknown-classes"],
      silent: [],
    },
  ];
}

export function restyleContracts(slice: string): Sample[] {
  return [
    {
      guards: "the CardContent contract lets a feature pad the content",
      path: `${slice}/components/lint-fixture-card-padding.tsx`,
      source: `import { Card, CardContent } from "~/components/ui/card";\n\nexport function LintFixtureCommentCard() {\n  return (\n    <Card>\n      <CardContent className="p-6" />\n    </Card>\n  );\n}\n`,
      silent: ["shadcn/no-restyle"],
      fires: [],
    },
    {
      guards: "the CardContent contract still keeps its colours",
      path: `${slice}/components/lint-fixture-card-colour.tsx`,
      source: `import { Card, CardContent } from "~/components/ui/card";\n\nexport function LintFixtureWorktreeCard() {\n  return (\n    <Card>\n      <CardContent className="bg-primary" />\n    </Card>\n  );\n}\n`,
      fires: ["shadcn/no-restyle"],
      silent: [],
    },
  ];
}

export function sharedStyle(
  slice: string,
  families: ReadonlySet<FrontFamily>,
): Sample[] {
  const lib = `${slice}/lib`;
  const samples: Sample[] = [];
  if (families.has("declarations-first")) {
    samples.push({
      guards: "a function comes before the type it returns",
      path: `${lib}/lint-fixture-declarations-first.ts`,
      source: `export function lintFixtureArtefactSize(): LintFixtureArtefactSize {\n  return { bytes: 0 };\n}\n\ntype LintFixtureArtefactSize = { bytes: number };\n`,
      fires: ["verdikt-style/declarations-before-functions"],
      silent: [],
    });
  }
  samples.push(
    {
      guards: "a sibling is imported through ./",
      path: `${lib}/lint-fixture-sibling.ts`,
      source: `import { lintFixtureCaseAgent } from "./LintFixtureCase";\n\nexport const lintFixtureSiblingAgent = lintFixtureCaseAgent;\n`,
      fires: ["eslint/no-restricted-imports"],
      silent: [],
    },
    ...qualityLimits(lib),
    strayComment(lib),
    namedAgent(lib),
  );
  return samples;
}
