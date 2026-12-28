import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { CommentAuthor } from "~/features/comments/components/comment-author";

const NAME = "A member whose name is longer than the row it is written in";
const author = { id: "0190a3c2-7b1e-7c00-8000-00000000a001", name: NAME };

it("cuts only the name when it is long, never the AI it was written with", () => {
  const { container } = render(
    <CommentAuthor
      comment={{ author, writtenWith: "Claude" }}
      className="text-row"
    />,
  );
  expect(container).toHaveTextContent(`${NAME} via Claude`);
  expect(screen.getByText(NAME)).toHaveClass("truncate");
  expect(screen.getByText("via Claude")).toHaveClass("shrink-0");
});

it("names nobody but the person for what they wrote, and someone when nobody is known", () => {
  const { container, rerender } = render(
    <CommentAuthor comment={{ author, writtenWith: null }} className="" />,
  );
  expect(container).toHaveTextContent(new RegExp(`^${NAME}$`));
  rerender(<CommentAuthor comment={undefined} className="" />);
  expect(container).toHaveTextContent(/^Someone$/);
});
