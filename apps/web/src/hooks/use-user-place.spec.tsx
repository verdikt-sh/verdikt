import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it } from "vitest";

import { useUserPlace } from "~/hooks/use-user-place";
import { askTerminalOf, userLeftTerminalOf } from "~/lib/terminal-focus";

function Page() {
  useUserPlace();
  return (
    <>
      <aside>
        <button type="button">Row</button>
        <iframe title="Document" sandbox="" />
      </aside>
      <button type="button">Resume</button>
      <div role="dialog">
        <button type="button">Trust</button>
      </div>
    </>
  );
}

function left(): boolean {
  return userLeftTerminalOf("s1");
}

function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

beforeEach(() => {
  askTerminalOf("s1");
});

it("tells a press beside the page from one on the page", async () => {
  const user = userEvent.setup();
  render(<Page />);

  await user.click(button("Row"));
  expect(left()).toBe(true);

  await user.click(button("Resume"));
  expect(left()).toBe(false);
});

it("counts the keys that move, and not the text typed before the terminal is there", async () => {
  const user = userEvent.setup();
  render(<Page />);
  button("Row").focus();

  await user.keyboard("hello");
  expect(left()).toBe(false);

  await user.keyboard("{ArrowDown}");
  expect(left()).toBe(true);
});

it("leaves an answer to a dialog out", async () => {
  const user = userEvent.setup();
  render(<Page />);

  await user.click(button("Trust"));
  expect(left()).toBe(false);

  await user.click(button("Row"));
  await user.click(button("Trust"));
  expect(left()).toBe(true);
});

it("notices the user in the frame of a document, whose keys never reach the page", () => {
  render(<Page />);

  screen.getByTitle("Document").focus();
  window.dispatchEvent(new Event("blur"));

  expect(left()).toBe(true);
});

it("stops listening with the page", async () => {
  const user = userEvent.setup();
  const { unmount } = render(<Page />);
  unmount();
  const beside = document.createElement("aside");
  document.body.append(beside);

  await user.click(beside);
  beside.remove();

  expect(left()).toBe(false);
});
