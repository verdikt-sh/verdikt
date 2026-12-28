import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";

import { DisconnectDialog } from "~/components/disconnect-dialog";
import { Button } from "~/components/ui/button";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

function Screen({ busy, onConfirm }: { busy: boolean; onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        Disconnect
      </Button>
      {open && (
        <DisconnectDialog
          organisation="Northwind"
          busy={busy}
          onCancel={() => {
            setOpen(false);
          }}
          onConfirm={onConfirm}
        />
      )}
    </>
  );
}

function openDialog(busy = false) {
  const onConfirm = vi.fn<() => void>();
  render(<Screen busy={busy} onConfirm={onConfirm} />);
  const opener = screen.getByRole("button", { name: "Disconnect" });
  opener.focus();
  fireEvent.click(opener);
  return { onConfirm, opener, dialog: screen.getByRole("dialog") };
}

it("asks to disconnect from the organization and says what comes back to Personal, what leaves this device and what stops", async () => {
  const { dialog } = openDialog();

  expect(
    screen.getByRole("heading", { name: "Disconnect from Northwind?" }),
  ).toBeInTheDocument();
  expect(dialog).toHaveTextContent(
    "Your tasks in Northwind come back to Personal. Tasks and documents of other members are removed from this device.",
  );
  expect(
    screen.getAllByRole("listitem").map((item) => item.textContent),
  ).toEqual([
    "Your tasks, documents and comments stay on this device, and you keep working.",
    "Board and Copy link are hidden until you connect again.",
    "Nothing new goes to the server. What is already there stays visible to the organization.",
  ]);
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });
});

it("says first how many changes the server does not have", () => {
  render(
    <DisconnectDialog
      organisation="Northwind"
      notSent={2}
      busy={false}
      onCancel={vi.fn<() => void>()}
      onConfirm={vi.fn<() => void>()}
    />,
  );

  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(
    "2 changes are not on the server yet. They come back to Personal too.",
  );
});

it("disconnects on its button and on ⌘↵", () => {
  const { onConfirm, dialog } = openDialog();

  fireEvent.click(screen.getByRole("button", { name: /^Disconnect/u }));
  fireEvent.keyDown(dialog, { key: "Enter", metaKey: true });

  expect(onConfirm).toHaveBeenCalledTimes(2);
});

it("closes on Cancel and gives the focus back to what opened it", async () => {
  const { onConfirm, opener } = openDialog();

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(opener).toHaveFocus();
  expect(onConfirm).not.toHaveBeenCalled();
});

it("holds both buttons, ⌘↵ and Escape while it disconnects", () => {
  const { onConfirm, dialog } = openDialog(true);

  fireEvent.keyDown(dialog, { key: "Enter", metaKey: true });
  fireEvent.keyDown(dialog, { key: "Escape" });

  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(screen.getByRole("button", { name: /^Disconnect/u })).toBeDisabled();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(onConfirm).not.toHaveBeenCalled();
});
