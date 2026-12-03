import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { OnlyCopyNotice } from "~/features/settings/components/only-copy-notice";

it("says this device holds the only copy and how to keep another", () => {
  render(<OnlyCopyNotice />);

  const notice = screen.getByRole("note", {
    name: "The only copy of your work is on this device.",
  });
  expect(notice).toHaveTextContent(
    "Export it from time to time, or connect to a server.",
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("holds the action it is given at its end", () => {
  render(
    <OnlyCopyNotice action={<button type="button">Export a copy</button>} />,
  );

  expect(
    screen.getByRole("note", {
      name: "The only copy of your work is on this device.",
    }),
  ).toContainElement(screen.getByRole("button", { name: "Export a copy" }));
});
