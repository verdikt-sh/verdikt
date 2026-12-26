import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  HeaderTitle,
  Page,
  PageHeader,
  PageSection,
  PageTitle,
} from "~/components/app-shell/page";

it("titles the page with its one top-level heading and its description", () => {
  render(
    <Page>
      <PageHeader title="Shortcuts" description="Fixed shortcuts." />
    </Page>,
  );

  expect(
    screen.getByRole("heading", { level: 1, name: "Shortcuts" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Fixed shortcuts.")).toBeInTheDocument();
});

it("leaves the description out when there is none", () => {
  render(<PageHeader title="About" />);

  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("About");
  expect(screen.queryByRole("paragraph")).not.toBeInTheDocument();
});

it("titles a screen from the header with its one top-level heading", () => {
  render(<HeaderTitle>Fix the login</HeaderTitle>);

  expect(
    screen.getByRole("heading", { level: 1, name: "Fix the login" }),
  ).toBeInTheDocument();
});

it("titles a section of the page below the page title", () => {
  render(
    <PageSection title="Connect with an existing account">
      <p>Form</p>
    </PageSection>,
  );

  expect(
    screen.getByRole("heading", {
      level: 2,
      name: "Connect with an existing account",
    }),
  ).toBeInTheDocument();
  expect(screen.getByText("Form")).toBeInTheDocument();
});

it("names a section after its title, with its description beside it", () => {
  render(
    <PageSection title="Open in" description="The menu follows this order.">
      <p>List</p>
    </PageSection>,
  );

  expect(screen.getByRole("region", { name: "Open in" })).toHaveTextContent(
    "The menu follows this order.",
  );
});

it("gives a section a heading title when asked", () => {
  render(
    <PageSection title="Open in" titleRole="heading">
      <p>List</p>
    </PageSection>,
  );

  expect(
    screen.getByRole("heading", { level: 2, name: "Open in" }),
  ).toHaveClass("text-section-title");
});

it("puts the action of a section in its heading row, after the description", () => {
  render(
    <PageSection
      title="Documents"
      description="3"
      action={<span role="group" aria-label="Layout" />}
    >
      <p>List</p>
    </PageSection>,
  );

  const section = screen.getByRole("region", { name: "Documents" });
  expect(section).toHaveTextContent(/^Documents3List$/);
  expect(
    within(section).getByRole("group", { name: "Layout" }),
  ).toBeInTheDocument();
});

it("names a ruled section after its title too, with its description beside it", () => {
  render(
    <PageSection title="Members" titleRole="group" look="ruled" description="3">
      <p>List</p>
    </PageSection>,
  );

  const section = screen.getByRole("region", { name: "Members" });
  expect(section).toHaveTextContent(/^Members3List$/u);
});

it("sets a welcome title larger than a page title when asked", () => {
  render(<PageHeader scale="welcome" title="Welcome to Verdikt" />);

  expect(
    screen.getByRole("heading", { level: 1, name: "Welcome to Verdikt" }),
  ).toHaveClass("text-welcome-title");
});

it("sets the title above a prompt larger still, as New task does", () => {
  render(<PageHeader scale="prompt" title="What are we working on?" />);

  expect(
    screen.getByRole("heading", { level: 1, name: "What are we working on?" }),
  ).toHaveClass("text-prompt-title");
});

function renderTitle(renaming: boolean) {
  const onRename = vi.fn<(title: string) => void>();
  const onRenamingChange = vi.fn<(renaming: boolean) => void>();
  render(
    <PageTitle
      title="Fix the login"
      fieldLabel="Task title"
      maxLength={40}
      renaming={renaming}
      onRenamingChange={onRenamingChange}
      onRename={onRename}
    />,
  );
  return { onRename, onRenamingChange };
}

function field(): HTMLInputElement {
  const input = screen.getByRole("textbox", { name: "Task title" });
  if (!(input instanceof HTMLInputElement)) throw new Error("no field");
  return input;
}

function RenamableTitle() {
  const [renaming, setRenaming] = useState(false);
  return (
    <PageTitle
      title="Fix the login"
      fieldLabel="Task title"
      maxLength={40}
      renaming={renaming}
      onRenamingChange={setRenaming}
      onRename={() => undefined}
    />
  );
}

function pressEnterAsABrowserDoes(target: HTMLElement): void {
  const unprevented = fireEvent.keyDown(target, { key: "Enter" });
  const focusedOnKeyPress = screen
    .queryAllByRole("button")
    .find((button) => button.matches(":focus"));
  if (unprevented && focusedOnKeyPress !== undefined) {
    fireEvent.click(focusedOnKeyPress);
  }
}

function titleButton(): HTMLElement {
  return screen.getByRole("button", { name: "Fix the login" });
}

describe("PageTitle", () => {
  it("titles the page with a heading that asks to be clicked to rename", () => {
    const { onRenamingChange } = renderTitle(false);

    const heading = screen.getByRole("heading", {
      level: 1,
      name: "Fix the login",
    });
    const button = within(heading).getByRole("button", {
      name: "Fix the login",
    });
    expect(button).toHaveAttribute("title", "Click to rename");
    fireEvent.click(button);
    expect(onRenamingChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("puts the focus in a field that holds the title, at most as long as it is told", () => {
    renderTitle(true);

    expect(field()).toHaveFocus();
    expect(field()).toHaveValue("Fix the login");
    expect(field()).toHaveAttribute("maxLength", "40");
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it("keeps the trimmed title on Enter, once", () => {
    const { onRename, onRenamingChange } = renderTitle(true);

    fireEvent.change(field(), { target: { value: "  Fix Safari  " } });
    fireEvent.keyDown(field(), { key: "Enter" });
    fireEvent.blur(field());

    expect(onRename).toHaveBeenCalledExactlyOnceWith("Fix Safari");
    expect(onRenamingChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("keeps the title when the field loses the focus", () => {
    const { onRename, onRenamingChange } = renderTitle(true);

    fireEvent.change(field(), { target: { value: "Fix Safari" } });
    fireEvent.blur(field());

    expect(onRename).toHaveBeenCalledExactlyOnceWith("Fix Safari");
    expect(onRenamingChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("drops what was typed on Escape, and keeps the key from reaching the screen", () => {
    const { onRename, onRenamingChange } = renderTitle(true);

    fireEvent.change(field(), { target: { value: "Fix Safari" } });
    const escape = fireEvent.keyDown(field(), { key: "Escape" });
    fireEvent.blur(field());

    expect(escape).toBe(false);
    expect(onRename).not.toHaveBeenCalled();
    expect(onRenamingChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("renames nothing when a new title came while the field was open and nothing was typed", () => {
    const onRename = vi.fn<(title: string) => void>();
    const titled = (title: string) => (
      <PageTitle
        title={title}
        fieldLabel="Task title"
        maxLength={40}
        renaming
        onRenamingChange={() => undefined}
        onRename={onRename}
      />
    );
    const { rerender } = render(titled("Fix the login"));

    rerender(titled("Login crash on Safari"));
    fireEvent.keyDown(field(), { key: "Enter" });

    expect(onRename).not.toHaveBeenCalled();
  });

  it.each(["Escape", "Enter"])(
    "gives the focus back to the title when %s closes the field",
    (key) => {
      render(<RenamableTitle />);
      fireEvent.click(titleButton());

      fireEvent.keyDown(field(), { key });

      expect(titleButton()).toHaveFocus();
    },
  );

  it("keeps the Enter that closed the field from pressing the title it gave the focus to", () => {
    render(<RenamableTitle />);
    fireEvent.click(titleButton());

    pressEnterAsABrowserDoes(field());

    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(titleButton()).toHaveFocus();
  });

  it("leaves the focus where the user clicked when the field loses it", () => {
    render(<RenamableTitle />);
    fireEvent.click(titleButton());
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);

    act(() => {
      elsewhere.focus();
    });

    expect(titleButton()).not.toHaveFocus();
    expect(elsewhere).toHaveFocus();
    elsewhere.remove();
  });

  it.each([
    ["blank", "   "],
    ["the same title", "Fix the login "],
  ])("renames nothing when the field holds %s", (_case, value) => {
    const { onRename, onRenamingChange } = renderTitle(true);

    fireEvent.change(field(), { target: { value } });
    fireEvent.keyDown(field(), { key: "Enter" });

    expect(onRename).not.toHaveBeenCalled();
    expect(onRenamingChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
