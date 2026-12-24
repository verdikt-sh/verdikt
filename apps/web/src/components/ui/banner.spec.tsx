import { fireEvent, render, screen, within } from "@testing-library/react";
import { CloudOff } from "lucide-react";
import { expect, it, vi } from "vitest";

import { Banner } from "~/components/ui/banner";
import { MESSAGES } from "~/lib/messages";

it.each(["muted", "destructive", "warning"] as const)(
  "shows the %s tone",
  (tone) => {
    render(<Banner tone={tone} role="status" icon={null} title="A state" />);

    expect(screen.getByRole("status")).toHaveAttribute("data-tone", tone);
    expect(screen.getByRole("status")).toHaveTextContent("A state");
  },
);

it("can be an alert", () => {
  render(<Banner tone="destructive" role="alert" icon={null} title="Broken" />);

  expect(screen.getByRole("alert")).toHaveTextContent("Broken");
});

it("can sit inside a live region of its caller, with no role of its own", () => {
  render(
    <div role="status">
      <Banner tone="muted" icon={null} title="Waiting" />
    </div>,
  );

  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(screen.getByRole("status")).toHaveTextContent("Waiting");
});

it("runs its action", () => {
  const onClick = vi.fn();
  render(
    <Banner
      tone="destructive"
      role="alert"
      icon={null}
      title="Broken"
      actions={[{ label: "Restart", onClick }]}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Restart" }));

  expect(onClick).toHaveBeenCalledOnce();
});

it("puts the label of a link action inside the link, and greys out an action with nothing to run", () => {
  render(
    <Banner
      tone="warning"
      role="status"
      icon={null}
      title="Held"
      actions={[
        {
          label: "Open the session",
          link: (label) => <a href="/sessions/s1">{label}</a>,
        },
        { label: "Resolve", disabled: true },
      ]}
    />,
  );

  expect(
    screen.getByRole("link", { name: "Open the session" }),
  ).toHaveAttribute("href", "/sessions/s1");
  expect(screen.getByRole("button", { name: "Resolve" })).toBeDisabled();
});

it("says the server cannot be reached in the warning tone, with its detail and Retry", () => {
  const message = MESSAGES["SERVER.UNREACHABLE"];
  render(
    <Banner
      tone="warning"
      role="status"
      icon={<CloudOff aria-hidden="true" />}
      title={message.text.replace("{server}", "verdikt.example.dev")}
      detail={message.detail}
      actions={[{ label: message.action, onClick: vi.fn() }]}
    />,
  );

  const banner = screen.getByRole("status");
  expect(banner).toHaveAttribute("data-tone", "warning");
  expect(banner).toHaveTextContent(
    "Can't reach verdikt.example.dev. Your work is saved on this device and syncs when the server is back.",
  );
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
});

it("can grey its action out while it runs", () => {
  render(
    <Banner
      tone="warning"
      role="status"
      icon={null}
      title="Waiting"
      actions={[{ label: "Retry", onClick: vi.fn(), disabled: true }]}
    />,
  );

  expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
});

it("keeps to one line by default, its one action outlined", () => {
  render(
    <Banner
      tone="warning"
      role="status"
      icon={null}
      title="Waiting"
      actions={[{ label: "Retry", onClick: vi.fn() }]}
    />,
  );

  expect(screen.getByRole("status")).toHaveAttribute("data-fit", "line");
  expect(screen.getByRole("paragraph")).toHaveClass("truncate");
  expect(screen.getByRole("button", { name: "Retry" })).toHaveAttribute(
    "data-variant",
    "outline",
  );
});

it("lets its text wrap and hides its detail in a narrow container when it fits by wrapping", () => {
  render(
    <Banner
      tone="warning"
      fit="wrap"
      role="alert"
      icon={null}
      title="Update Verdikt."
      detail="Sharing is paused."
    />,
  );

  const banner = screen.getByRole("alert");
  expect(banner).toHaveAttribute("data-fit", "wrap");
  expect(screen.getByRole("paragraph")).not.toHaveClass("truncate");
  expect(screen.getByText("Sharing is paused.")).toHaveClass(
    "hidden",
    "@min-[720px]:inline",
  );
});

it("keeps its note in a narrow container, with or without a detail", () => {
  render(
    <Banner
      tone="warning"
      fit="wrap"
      role="alert"
      icon={null}
      title="Update Verdikt."
      note="Sharing is paused."
    />,
  );

  expect(screen.getByRole("paragraph")).toHaveTextContent(
    "Update Verdikt. Sharing is paused.",
  );
  expect(screen.getByText(/Sharing is paused/u)).not.toHaveClass("hidden");
});

it("shows its actions in order, the first outlined and the others ghost", () => {
  const onGet = vi.fn();
  const onDocs = vi.fn();
  render(
    <Banner
      tone="warning"
      fit="wrap"
      role="alert"
      icon={null}
      title="Update Verdikt."
      actions={[
        { label: "Get 0.4.0", external: true, onClick: onGet },
        { label: "Docs", external: true, onClick: onDocs },
        { label: "Check again", onClick: vi.fn() },
      ]}
    />,
  );

  const buttons = screen.getAllByRole("button");
  expect(buttons.map((button) => button.textContent)).toEqual([
    "Get 0.4.0",
    "Docs",
    "Check again",
  ]);
  expect(buttons.map((button) => button.dataset.variant)).toEqual([
    "outline",
    "ghost",
    "ghost",
  ]);
  expect(buttons.map((button) => button.dataset.size)).toEqual([
    "xs",
    "xs",
    "xs",
  ]);

  fireEvent.click(screen.getByRole("button", { name: "Docs" }));

  expect(onDocs).toHaveBeenCalledOnce();
  expect(onGet).not.toHaveBeenCalled();
});

it("marks an action that leaves the app with an arrow at its end", () => {
  render(
    <Banner
      tone="warning"
      icon={null}
      title="Update Verdikt."
      actions={[
        { label: "Docs", external: true, onClick: vi.fn() },
        { label: "Check again", onClick: vi.fn() },
      ]}
    />,
  );

  expect(screen.getByRole("button", { name: "Docs" }).innerHTML).toContain(
    "lucide-arrow-up-right",
  );
  expect(
    screen.getByRole("button", { name: "Check again" }).innerHTML,
  ).not.toContain("<svg");
});

it("greys out a busy action and spins beside its label", () => {
  render(
    <Banner
      tone="warning"
      icon={null}
      title="Update Verdikt."
      actions={[{ label: "Check again", busy: true, onClick: vi.fn() }]}
    />,
  );

  const button = screen.getByRole("button", { name: "Check again" });
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute("aria-busy", "true");
  expect(button.innerHTML).toContain("lucide-loader-circle");
  expect(button.innerHTML).toContain(
    "animate-spin motion-reduce:animate-pulse!",
  );
});

it("keeps the space between title and detail outside the detail", () => {
  render(
    <Banner
      tone="destructive"
      role="alert"
      icon={null}
      title="It failed."
      detail="Fix it, then run it again."
    />,
  );

  expect(screen.getByText("Fix it, then run it again.")).toHaveTextContent(
    /^Fix it, then run it again\.$/u,
    { normalizeWhitespace: false },
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "It failed. Fix it, then run it again.",
  );
});

it("puts a title with no detail on its line as a block, not inline", () => {
  render(<Banner tone="muted" role="status" icon={null} title="Off" />);

  const line = within(screen.getByRole("status")).getByRole("paragraph");
  expect(screen.getByText("Off")).toBe(line);
  expect(line).toHaveClass("text-muted-foreground");
});

it("sits at the top of what it heads by default, or at the bottom of what it closes", () => {
  render(
    <>
      <Banner tone="muted" role="status" icon={null} title="Top" />
      <Banner tone="muted" role="alert" edge="bottom" icon={null} title="End" />
    </>,
  );

  expect(screen.getByRole("status")).toHaveAttribute("data-edge", "top");
  expect(screen.getByRole("status")).toHaveClass("bg-muted/60", "gap-2.5");
  expect(screen.getByRole("alert")).toHaveAttribute("data-edge", "bottom");
  expect(screen.getByRole("alert")).toHaveClass("bg-muted/40", "gap-3");
});

it("shows what its caller puts beside the action, and the action's icon", () => {
  render(
    <Banner
      tone="destructive"
      role="alert"
      edge="bottom"
      icon={null}
      title="Failed"
      aside={<span>How it works</span>}
      actions={[
        {
          label: "Run again",
          icon: <svg data-testid="again" />,
          onClick: () => undefined,
        },
      ]}
    />,
  );

  expect(screen.getByText("How it works")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Run again" })).toContainElement(
    screen.getByTestId("again"),
  );
  expect(screen.getByRole("button", { name: "Run again" })).toHaveAttribute(
    "data-size",
    "sm",
  );
});

it("shows its detail on a line of its own when it has an edge all around", () => {
  render(
    <Banner
      tone="warning"
      role="status"
      edge="around"
      icon={null}
      title="Almost full"
      note="(9 of 10)."
      detail="Make room."
    />,
  );

  expect(screen.getByRole("status")).toHaveTextContent(
    "Almost full (9 of 10). Make room.",
  );
  expect(screen.getByText("Make room.")).toHaveClass("block");
});
