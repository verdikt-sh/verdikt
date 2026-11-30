import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { LinkCard } from "~/features/terminal/components/link-card";
import type { HoveredLink } from "~/features/terminal/lib/xterm-links";

const WARNING =
  "This is the domain's real name: it is written with letters of another alphabet.";

type HoveredWebLink = Extract<HoveredLink, { kind: "web" }>;

function hovered(link: Partial<HoveredWebLink> = {}): HoveredWebLink {
  return {
    kind: "web",
    scheme: "https://",
    host: "datatracker.ietf.org",
    rest: "/doc/draft/",
    lookalike: false,
    opensWith: "⌘",
    place: { left: 24, top: 170, height: 17 },
    ...link,
  };
}

it("shows the whole address with its host, and how to open it", () => {
  render(<LinkCard link={hovered()} action="opens it in your browser" />);

  const card = screen.getByRole("tooltip");
  expect(card).toHaveTextContent(
    "https://datatracker.ietf.org/doc/draft/⌘clickopens it in your browser",
  );
  expect(screen.getByText("datatracker.ietf.org")).not.toHaveClass(
    "text-warning",
  );
  expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
});

it("flags a host written in another alphabet, and says what it is", () => {
  render(
    <LinkCard
      link={hovered({ host: "xn--datatrcker-4qi.ietf.org", lookalike: true })}
      action="opens it in your browser"
    />,
  );

  expect(screen.getByText("xn--datatrcker-4qi.ietf.org")).toHaveClass(
    "text-warning",
  );
  expect(screen.getByRole("tooltip")).toHaveTextContent(WARNING);
});

it("names the key the link opens with", () => {
  render(
    <LinkCard
      link={hovered({ opensWith: "⌃" })}
      action="opens it in your browser"
    />,
  );

  expect(screen.getByRole("tooltip")).toHaveTextContent(
    "⌃clickopens it in your browser",
  );
});

it("sits above the link, or below it when the link is on the first rows", () => {
  const { rerender } = render(
    <LinkCard link={hovered()} action="opens it in your browser" />,
  );
  expect(screen.getByRole("tooltip")).toHaveClass("pb-1");
  expect(screen.getByRole("tooltip")).not.toHaveClass("pt-1");

  rerender(
    <LinkCard
      link={hovered({ place: { left: 0, top: 17, height: 17 } })}
      action="opens it in your browser"
    />,
  );
  expect(screen.getByRole("tooltip")).toHaveClass("pt-1");
  expect(screen.getByRole("tooltip")).not.toHaveClass("pb-1");
});

it("shows an address alone when it is not told where it opens", () => {
  render(<LinkCard link={hovered()} action={undefined} />);

  expect(screen.getByRole("tooltip")).toHaveTextContent(
    /^https:\/\/datatracker\.ietf\.org\/doc\/draft\/$/u,
  );
});

it("shows nothing without a hovered link", () => {
  render(<LinkCard link={undefined} action="opens it in your browser" />);

  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
});

const PATH_LINK: HoveredLink = {
  kind: "path",
  written: "src/auth/login.ts:12:5",
  target: { path: "src/auth/login.ts", line: 12, column: 5 },
  opensWith: "⌘",
  place: { left: 24, top: 170, height: 17 },
};

it("shows a path as it is written, and what a click on it does", () => {
  render(<LinkCard link={PATH_LINK} action="shows it in the reader" />);

  expect(screen.getByRole("tooltip")).toHaveTextContent(
    "src/auth/login.ts:12:5⌘clickshows it in the reader",
  );
});

it("shows only the path while it does not know where the path opens", () => {
  render(<LinkCard link={PATH_LINK} action={undefined} />);

  expect(screen.getByRole("tooltip")).toHaveTextContent(
    /^src\/auth\/login\.ts:12:5$/u,
  );
});
