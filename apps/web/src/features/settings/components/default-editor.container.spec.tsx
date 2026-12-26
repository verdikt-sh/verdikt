import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { DefaultEditorContainer } from "~/features/settings/default-editor.container";

const SAVED = [
  { id: "finder", kind: "finder", name: "Finder", hidden: false },
  {
    id: "c1",
    kind: "command",
    name: "tmux window",
    command: "tmux new-window -c {path}",
  },
  {
    id: "c2",
    kind: "command",
    name: "Lazygit",
    command: "lazygit -p {path}",
  },
];

const host = vi.hoisted(() => ({
  items: [] as unknown[],
  save: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    openIn: {
      list: () => Promise.resolve({ items: host.items, detected: true }),
      save: (input: unknown) => host.save(input),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

function keepsWhatIsSaved(): void {
  host.save.mockImplementation((input) => {
    host.items = (input as { items: unknown[] }).items;
    return Promise.resolve(null);
  });
}

beforeEach(() => {
  host.items = SAVED;
  host.save.mockReset();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  return () => {
    vi.unstubAllGlobals();
  };
});

function renderEditor(): { leave: () => void } {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const screenWith = (editor: boolean) => (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {editor && <DefaultEditorContainer />}
        <ToasterMount />
      </TooltipProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(screenWith(true));
  return {
    leave: () => {
      rerender(screenWith(false));
    },
  };
}

it("says a refused removal was not saved, with no action, and puts the command back", async () => {
  host.save.mockRejectedValue(new Error("refused"));
  renderEditor();

  fireEvent.click(
    await screen.findByRole("button", { name: "Remove tmux window" }),
  );

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Try again" }),
  ).not.toBeInTheDocument();
  expect(
    await screen.findByRole("button", { name: "Remove tmux window" }),
  ).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(
      screen.queryByRole("button", { name: "Undo" }),
    ).not.toBeInTheDocument();
  });
});

it("says a refused change of what the menu shows was not saved", async () => {
  host.save.mockRejectedValue(new Error("refused"));
  renderEditor();

  fireEvent.click(
    await screen.findByRole("button", { name: "Show Finder in the menu" }),
  );

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
});

it("says nothing when the change is saved", async () => {
  host.save.mockResolvedValue(null);
  renderEditor();

  fireEvent.click(
    await screen.findByRole("button", { name: "Remove tmux window" }),
  );

  await vi.waitFor(() => {
    expect(host.save).toHaveBeenCalledOnce();
  });
  expect(
    screen.queryByText("Couldn't save your change"),
  ).not.toBeInTheDocument();
});

function savedIds(call: number): string[] {
  const input = host.save.mock.calls[call]?.[0] as
    | { items: { id: string; hidden?: boolean }[] }
    | undefined;
  if (input === undefined) throw new Error(`no save number ${call}`);
  return input.items.map((item) =>
    item.hidden === true ? `${item.id} (hidden)` : item.id,
  );
}

function rowIds(): string[] {
  return screen
    .getAllByRole("button", { name: /^Move / })
    .map((handle) =>
      (handle.getAttribute("aria-label") ?? "").replace(/^Move /, ""),
    );
}

function defaultEditor(): string | undefined {
  return screen
    .getByText("Default editor")
    .closest("li")
    ?.querySelector("[data-reorder-handle]")
    ?.getAttribute("aria-label")
    ?.replace(/^Move /, "");
}

function toastFor(name: string): HTMLElement {
  const item = screen
    .getAllByRole("listitem")
    .find(
      (listItem) =>
        listItem.hasAttribute("data-sonner-toast") &&
        listItem.textContent.includes(name),
    );
  if (item === undefined) throw new Error(`no toast for ${name}`);
  return item;
}

it("says a removed custom command in a toast whose Undo puts it back at its place, saved, with the focus on its handle", async () => {
  keepsWhatIsSaved();
  renderEditor();
  fireEvent.click(
    await screen.findByRole("button", { name: "Remove tmux window" }),
  );
  expect(await screen.findByText("Custom command removed")).toBeInTheDocument();
  expect(rowIds()).toEqual(["Finder", "Lazygit"]);

  fireEvent.click(
    within(toastFor("tmux window")).getByRole("button", { name: "Undo" }),
  );

  await vi.waitFor(() => {
    expect(host.save).toHaveBeenCalledTimes(2);
  });
  expect(savedIds(1)).toEqual(["finder", "c1", "c2"]);
  expect(rowIds()).toEqual(["Finder", "tmux window", "Lazygit"]);
  await vi.waitFor(() => {
    expect(
      screen.getByRole("button", { name: "Move tmux window" }),
    ).toHaveFocus();
  });
});

it("makes a removed default editor the default editor again on Undo", async () => {
  keepsWhatIsSaved();
  renderEditor();
  await screen.findByRole("button", { name: "Remove tmux window" });
  expect(defaultEditor()).toBe("tmux window");
  fireEvent.click(screen.getByRole("button", { name: "Remove tmux window" }));
  await vi.waitFor(() => {
    expect(defaultEditor()).toBe("Lazygit");
  });

  fireEvent.click(
    within(await waitForToast("tmux window")).getByRole("button", {
      name: "Undo",
    }),
  );

  await vi.waitFor(() => {
    expect(defaultEditor()).toBe("tmux window");
  });
});

it("keeps the changes made after a removal when that removal is undone", async () => {
  keepsWhatIsSaved();
  renderEditor();
  fireEvent.click(
    await screen.findByRole("button", { name: "Remove tmux window" }),
  );
  const undo = within(await waitForToast("tmux window")).getByRole("button", {
    name: "Undo",
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Show Finder in the menu" }),
  );

  fireEvent.click(undo);

  await vi.waitFor(() => {
    expect(host.save).toHaveBeenCalledTimes(3);
  });
  expect(savedIds(2)).toEqual(["finder (hidden)", "c1", "c2"]);
});

it("gives each removal a toast of its own that undoes only that removal", async () => {
  keepsWhatIsSaved();
  renderEditor();
  fireEvent.click(
    await screen.findByRole("button", { name: "Remove tmux window" }),
  );
  await waitForToast("tmux window");
  fireEvent.click(screen.getByRole("button", { name: "Remove Lazygit" }));
  const lazygit = await waitForToast("Lazygit");
  expect(screen.getAllByText("Custom command removed")).toHaveLength(2);

  fireEvent.click(within(lazygit).getByRole("button", { name: "Undo" }));

  await vi.waitFor(() => {
    expect(rowIds()).toEqual(["Finder", "Lazygit"]);
  });
  fireEvent.click(
    within(toastFor("tmux window")).getByRole("button", { name: "Undo" }),
  );
  await vi.waitFor(() => {
    expect(rowIds()).toEqual(["Finder", "tmux window", "Lazygit"]);
  });
});

it("says an Undo the host refuses was not saved, even after leaving the screen", async () => {
  keepsWhatIsSaved();
  const { leave } = renderEditor();
  fireEvent.click(
    await screen.findByRole("button", { name: "Remove tmux window" }),
  );
  const undo = within(await waitForToast("tmux window")).getByRole("button", {
    name: "Undo",
  });
  await vi.waitFor(() => {
    expect(host.save).toHaveBeenCalledOnce();
  });
  leave();
  host.save.mockRejectedValue(new Error("refused"));

  fireEvent.click(undo);

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
});

it("drops the Undo of a refused removal even when another change followed it", async () => {
  const refusal = Promise.withResolvers<null>();
  host.save.mockReturnValueOnce(refusal.promise).mockResolvedValue(null);
  renderEditor();
  fireEvent.click(
    await screen.findByRole("button", { name: "Remove tmux window" }),
  );
  await waitForToast("tmux window");
  fireEvent.click(
    screen.getByRole("button", { name: "Show Finder in the menu" }),
  );

  refusal.reject(new Error("refused"));

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(
      screen.queryByRole("button", { name: "Undo" }),
    ).not.toBeInTheDocument();
  });
});

async function waitForToast(name: string): Promise<HTMLElement> {
  return vi.waitFor(() => toastFor(name));
}
