import type { DocumentKind } from "@repo/sdk";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import {
  DocumentKindIcon,
  DocumentThumbnail,
} from "~/components/ui/document-thumbnail";

const KINDS: readonly (readonly [DocumentKind, string, string])[] = [
  ["markdown", "Markdown", "text-document-markdown"],
  ["html", "HTML", "text-document-html"],
  ["image", "Image", "text-document-image"],
  ["pdf", "PDF", "text-document-pdf"],
  ["other-file", "File", "text-document-file"],
];

it.each(KINDS)(
  "names a %s document by its kind, in the tint of that kind",
  (kind, name, tint) => {
    render(<DocumentKindIcon kind={kind} size="card" />);

    const icon = screen.getByRole("img", { name });
    expect(icon).toHaveClass(tint);
  },
);

it.each(KINDS)("draws a sheet for a %s document", (kind) => {
  render(<DocumentThumbnail kind={kind} title="shot.png" excerpt="" />);

  expect(screen.getByText("shot.png")).toBeInTheDocument();
});
