import { QueryClient } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { renderAt } from "~/__tests__/render-at";
import { TaskBreadcrumb } from "~/features/task-view/components/task-breadcrumb";

it("ends on the name of the run, in full on hover", async () => {
  const run = "Refund sent twice on retry when the bank answers late";
  renderAt({
    path: "/",
    queryClient: new QueryClient(),
    screen: (
      <TaskBreadcrumb
        repoName="platform"
        title="Another title"
        startedBy={{ id: "a", name: "Fix ready tickets", run }}
      />
    ),
  });

  expect(await screen.findByText(run)).toHaveAttribute("title", run);
});
