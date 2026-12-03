import type { TaskRunning, TaskState } from "@repo/sdk";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import {
  readingOf,
  TaskStateSwitch,
} from "~/features/task-view/components/task-state-switch";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

const MISSING = "Needs Claude Code, which is not installed on this device.";

type SwitchProps = React.ComponentProps<typeof TaskStateSwitch>;

type SwitchInput = Omit<SwitchProps, "reading" | "turns"> &
  Partial<Pick<SwitchProps, "turns">> & {
    state: TaskState;
    running?: TaskRunning | undefined;
    sessionOn?: boolean;
  };

function renderSwitch({
  state,
  running = "running",
  sessionOn = false,
  turns = "on-and-off",
  ...props
}: SwitchInput) {
  return render(
    <TooltipProvider>
      <TaskStateSwitch
        reading={readingOf({ state, running, sessionOn })}
        turns={turns}
        {...props}
      />
    </TooltipProvider>,
  );
}

it("says a task is on in words, offers Turn off with what it does, and turns it off", async () => {
  const onTurn = vi.fn();
  const { container } = renderSwitch({
    state: "on",
    disabledReason: null,
    onTurn,
  });

  expect(container).toHaveTextContent(/^OnTurn off$/);
  const button = screen.getByRole("button", { name: "Turn off" });
  expect(button).not.toHaveAttribute("aria-disabled");
  act(() => {
    button.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    /^Stop its sessions and run teardown$/,
  );

  fireEvent.click(button);
  expect(onTurn).toHaveBeenCalledExactlyOnceWith("off");
});

it("never greys out Turn off, even when agents cannot start", () => {
  const onTurn = vi.fn();
  renderSwitch({ state: "on", disabledReason: MISSING, onTurn });

  const button = screen.getByRole("button", { name: "Turn off" });
  expect(button).not.toHaveAttribute("aria-disabled");
  fireEvent.click(button);
  expect(onTurn).toHaveBeenCalledExactlyOnceWith("off");
});

it("says a task is off in words, offers Turn on with what it does, and turns it on", async () => {
  const onTurn = vi.fn();
  const { container } = renderSwitch({
    state: "off",
    disabledReason: null,
    onTurn,
  });

  expect(container).toHaveTextContent(/^OffTurn on$/);
  const button = screen.getByRole("button", { name: "Turn on" });
  act(() => {
    button.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    /^Run launch, then resume$/,
  );

  fireEvent.click(button);
  expect(onTurn).toHaveBeenCalledExactlyOnceWith("on");
});

it("greys Turn on out, still focusable, with only the reason in its tooltip, and turns nothing on", async () => {
  const onTurn = vi.fn();
  renderSwitch({ state: "off", disabledReason: MISSING, onTurn });

  const button = screen.getByRole("button", { name: "Turn on" });
  act(() => {
    button.focus();
  });

  expect(button).toHaveAttribute("aria-disabled", "true");
  expect(button).toHaveFocus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    /^Needs Claude Code, which is not installed on this device\.$/,
  );
  fireEvent.click(button);
  expect(onTurn).not.toHaveBeenCalled();
});

it("says a task whose launch left nothing running is ready, and still offers Turn off", () => {
  const onTurn = vi.fn();
  const { container } = renderSwitch({
    state: "on",
    running: "ready",
    disabledReason: null,
    onTurn,
  });

  expect(container).toHaveTextContent(/^ReadyTurn off$/);
});

it("says a task that is on but whose launch has not run since the app opened is paused, and Resume turns it on so launch runs", async () => {
  const onTurn = vi.fn();
  const { container } = renderSwitch({
    state: "on",
    running: "stopped",
    disabledReason: null,
    onTurn,
  });

  expect(container).toHaveTextContent(/^PausedResume$/);
  const button = screen.getByRole("button", { name: "Resume" });
  act(() => {
    button.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    /^Run launch again, then resume$/,
  );
  fireEvent.click(button);
  expect(onTurn).toHaveBeenCalledExactlyOnceWith("on");
});

it("greys Resume out with the reason when agents cannot start, and resumes nothing", () => {
  const onTurn = vi.fn();
  renderSwitch({
    state: "on",
    running: "stopped",
    disabledReason: MISSING,
    onTurn,
  });

  const button = screen.getByRole("button", { name: "Resume" });
  expect(button).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(button);
  expect(onTurn).not.toHaveBeenCalled();
});

it("says a task is on while one of its sessions runs, whatever launch left", () => {
  const { container } = renderSwitch({
    state: "on",
    running: "stopped",
    sessionOn: true,
    disabledReason: null,
    onTurn: vi.fn(),
  });

  expect(container).toHaveTextContent(/^OnTurn off$/);
});

it("says an off task is off and offers no Turn on when the task cannot be turned on", () => {
  const { container } = renderSwitch({
    state: "off",
    disabledReason: null,
    turns: "off-only",
    onTurn: vi.fn(),
  });

  expect(container).toHaveTextContent(/^Off$/);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("still offers Turn off on a task that cannot be turned on, which stops only its sessions", async () => {
  const onTurn = vi.fn();
  renderSwitch({
    state: "on",
    disabledReason: null,
    turns: "off-only",
    onTurn,
  });

  const button = screen.getByRole("button", { name: "Turn off" });
  act(() => {
    button.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    /^Stop its sessions$/,
  );
  fireEvent.click(button);
  expect(onTurn).toHaveBeenCalledExactlyOnceWith("off");
});
