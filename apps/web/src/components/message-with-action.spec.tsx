import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { MessageWithAction } from "~/components/message-with-action";

it("puts the action where the sentence names it", () => {
  render(
    <p data-testid="line">
      <MessageWithAction
        text="This Mac holds Alex's work. Sign in as alex, or {action} first."
        action={<button type="button">remove Northwind from this Mac</button>}
      />
    </p>,
  );

  expect(screen.getByTestId("line")).toHaveTextContent(
    "This Mac holds Alex's work. Sign in as alex, or remove Northwind from this Mac first.",
  );
  expect(
    screen.getByRole("button", { name: "remove Northwind from this Mac" }),
  ).toBeInTheDocument();
});

it("puts the action at the end of a sentence that ends with it", () => {
  render(
    <p data-testid="line">
      <MessageWithAction
        text="Northwind is connected as Alex. {action}"
        action={<button type="button">Disconnect it first.</button>}
      />
    </p>,
  );

  expect(screen.getByTestId("line")).toHaveTextContent(
    "Northwind is connected as Alex. Disconnect it first.",
  );
});

it("shows a sentence without a place for the action as it is", () => {
  render(
    <p data-testid="line">
      <MessageWithAction
        text="Something went wrong."
        action={<button type="button">Retry</button>}
      />
    </p>,
  );

  expect(screen.getByTestId("line")).toHaveTextContent("Something went wrong.");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
