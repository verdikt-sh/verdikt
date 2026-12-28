import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { NotSentChip } from "~/components/not-sent-chip";
import type { UnsentActions } from "~/hooks/use-unsent-actions";

const ACTIONS: UnsentActions = {
  mark: "Not sent",
  subject: "Your team has not received this",
  reason: "The server could not save it.",
  triedAgain: false,
  main: { label: "Retry", busy: false, onClick: vi.fn<() => void>() },
  copy: null,
};

function Thread({ sent }: { sent: boolean }) {
  return (
    <article>
      {sent ? null : <NotSentChip actions={ACTIONS} />}
      <textarea aria-label="Reply" />
    </article>
  );
}

it("moves the focus to the reply once Retry sent the comment", async () => {
  const { rerender } = render(<Thread sent={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Not sent" }));
  const retry = await screen.findByRole("button", { name: "Retry" });
  retry.focus();

  rerender(<Thread sent />);

  await waitFor(() => {
    expect(screen.getByRole("textbox", { name: "Reply" })).toHaveFocus();
  });
});

it("leaves the focus where it is when it was elsewhere", async () => {
  const { rerender } = render(
    <>
      <Thread sent={false} />
      <button type="button">Elsewhere</button>
    </>,
  );
  const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
  elsewhere.focus();

  rerender(
    <>
      <Thread sent />
      <button type="button">Elsewhere</button>
    </>,
  );
  await new Promise((resolve) => {
    setTimeout(resolve, 5);
  });

  expect(elsewhere).toHaveFocus();
});
