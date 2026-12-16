import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { TaskMeta } from "~/features/task-view/components/task-meta";

it("names the repo and the branch, then what the view adds after them", () => {
  const { container } = render(
    <TaskMeta repoName="platform" branch="ada/fix-the-login">
      <span>On</span>
    </TaskMeta>,
  );

  expect(container).toHaveTextContent(
    /^Repository platformBranch ada\/fix-the-loginOn$/,
  );
});

it("leaves out what the task does not have yet", () => {
  const { container } = render(<TaskMeta repoName="platform" branch={null} />);

  expect(container).toHaveTextContent(/^Repository platform$/);
  expect(screen.queryByText(/Branch/)).not.toBeInTheDocument();
});

it("says the base the task started from, with the commit shortened", () => {
  const { container } = render(
    <TaskMeta
      repoName="platform"
      branch="ada/fix-the-login"
      base={{
        ref: "origin/main",
        commit: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      }}
    />,
  );

  expect(container).toHaveTextContent(
    /^Repository platformBranch ada\/fix-the-loginBase from origin\/main·a1b2c3d$/,
  );
});
