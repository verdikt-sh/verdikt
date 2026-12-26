import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { JoinForm } from "~/features/server/components/join-form";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

const PASSWORD = "staple-battery-horse";

type Props = Parameters<typeof JoinForm>[0];

async function renderForm(props: Partial<Props> = {}) {
  const onSubmit = vi.fn();
  const onNotNow = vi.fn();
  const root = createRootRoute();
  const join = createRoute({
    getParentRoute: () => root,
    path: "/join",
    component: () => (
      <JoinForm
        kind="invitation"
        organisation="Northwind"
        host="verdikt.northwind.dev"
        invitedBy="Léa Moreau"
        email={null}
        suggestedName="Sam Rivera"
        pending={false}
        error={null}
        refused={false}
        copiesConversations={false}
        onSubmit={onSubmit}
        onNotNow={onNotNow}
        {...props}
      />
    ),
  });
  const app = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <p>The app</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([join, app]),
    history: createMemoryHistory({ initialEntries: ["/join"] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole("form");
  return { onSubmit, onNotNow };
}

function type(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

it.each([
  { kind: "invitation", email: null },
  { kind: "reset", email: "sam@northwind.dev" },
] as const)(
  "says before joining with a $kind link that conversations are copied to the server (ADR-0112)",
  async (link) => {
    await renderForm({ ...link, copiesConversations: true });

    expect(screen.getByRole("form")).toHaveTextContent(
      "Your conversations are copied to the server and shown to no other member. They hold what your agents read and ran. No other code or terminal output leaves this device.",
    );
  },
);

it("names no copy of the conversations when the server keeps none", async () => {
  await renderForm({ copiesConversations: false });

  expect(screen.queryByText(/conversations/u)).not.toBeInTheDocument();
});

it("asks the invited person for an email and a password, Email first", async () => {
  await renderForm();

  expect(
    screen.getByRole("heading", { name: "Join Northwind" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Léa Moreau invited you to Northwind on/),
  ).toHaveTextContent(
    "Léa Moreau invited you to Northwind on verdikt.northwind.dev. Create your password to sign in.",
  );
  expect(screen.getByLabelText("Email")).toHaveFocus();
  expect(screen.getByLabelText("Email")).not.toHaveAttribute("readonly");
  expect(screen.getByLabelText("Password")).toHaveAttribute(
    "placeholder",
    "At least 12 characters",
  );
  expect(screen.getByLabelText("Confirm password")).toHaveAttribute(
    "placeholder",
    "Once more",
  );
});

it("shows the email the link carries, read only, and starts on Password", async () => {
  const { onSubmit } = await renderForm({ email: "ines@northwind.dev" });

  expect(screen.getByLabelText("Email")).toHaveValue("ines@northwind.dev");
  expect(screen.getByLabelText("Email")).toHaveAttribute("readonly");
  expect(screen.getByLabelText("Password")).toHaveFocus();
  type("Password", PASSWORD);
  type("Confirm password", PASSWORD);
  fireEvent.click(
    screen.getByRole("button", { name: /Create password and join/ }),
  );

  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
    email: null,
    password: PASSWORD,
    name: "Sam Rivera",
  });
});

it.each([
  {
    kind: "first-admin" as const,
    invitedBy: null,
    text: "You are the owner of Northwind on verdikt.northwind.dev. Create your password to sign in.",
  },
  {
    kind: "invitation" as const,
    invitedBy: null,
    text: "You are invited to Northwind on verdikt.northwind.dev. Create your password to sign in.",
  },
])(
  "words a $kind link without an inviter",
  async ({ kind, invitedBy, text }) => {
    await renderForm({ kind, invitedBy });

    expect(screen.getByText(/Northwind on/)).toHaveTextContent(text);
  },
);

it("asks only for a new password on a reset link", async () => {
  await renderForm({ kind: "reset", email: "alex@northwind.dev" });

  expect(
    screen.getByRole("heading", { name: "Choose a new password" }),
  ).toBeInTheDocument();
  expect(screen.getByText(/For alex@northwind.dev/)).toHaveTextContent(
    "For alex@northwind.dev in Northwind on verdikt.northwind.dev. Your old password no longer works.",
  );
  expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Password")).toHaveFocus();
  expect(
    screen.getByRole("button", { name: /Save password and sign in/ }),
  ).toBeInTheDocument();
});

it("says under each field what is missing, and sends nothing", async () => {
  const { onSubmit } = await renderForm();

  type("Password", "short");
  fireEvent.click(
    screen.getByRole("button", { name: /Create password and join/ }),
  );

  expect(screen.getByText("Enter your email.")).toBeInTheDocument();
  expect(screen.getByText("Use at least 12 characters.")).toBeInTheDocument();
  expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
    "Use at least 12 characters.",
  );
  type("Password", PASSWORD);
  type("Confirm password", `${PASSWORD}!`);
  fireEvent.click(
    screen.getByRole("button", { name: /Create password and join/ }),
  );
  expect(
    screen.getByText("The two passwords don't match."),
  ).toBeInTheDocument();
  type("Password", "a".repeat(129));
  type("Confirm password", "a".repeat(129));
  fireEvent.click(
    screen.getByRole("button", { name: /Create password and join/ }),
  );
  expect(screen.getByText("Use a shorter password.")).toBeInTheDocument();
  expect(onSubmit).not.toHaveBeenCalled();
});

it("sends the typed email and the password on ⌘↵", async () => {
  const { onSubmit } = await renderForm();
  type("Email", " sam@northwind.dev ");
  type("Password", PASSWORD);
  type("Confirm password", PASSWORD);

  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
    email: "sam@northwind.dev",
    password: PASSWORD,
    name: "Sam Rivera",
  });
});

it("fills Your name with the name of the Mac's account, and sends the name typed instead", async () => {
  const { onSubmit } = await renderForm({ email: "ines@northwind.dev" });

  expect(screen.getByLabelText("Your name")).toHaveValue("Sam Rivera");
  type("Your name", "  Inès Laurent ");
  type("Password", PASSWORD);
  type("Confirm password", PASSWORD);
  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
    email: null,
    password: PASSWORD,
    name: "Inès Laurent",
  });
});

it("asks for a name when Your name is left empty, and sends nothing", async () => {
  const { onSubmit } = await renderForm({
    email: "ines@northwind.dev",
    suggestedName: null,
  });

  expect(screen.getByLabelText("Your name")).toHaveValue("");
  type("Password", PASSWORD);
  type("Confirm password", PASSWORD);
  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  expect(screen.getByText("Enter your name.")).toBeInTheDocument();
  expect(onSubmit).not.toHaveBeenCalled();
});

it("greys the button and sends nothing more while it sends", async () => {
  const { onSubmit } = await renderForm({ pending: true });
  type("Email", "sam@northwind.dev");
  type("Password", PASSWORD);
  type("Confirm password", PASSWORD);

  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  expect(
    screen.getByRole("button", { name: /Create password and join/ }),
  ).toBeDisabled();
  expect(onSubmit).not.toHaveBeenCalled();
});

it("shows what the server refused, under Email or under the form", async () => {
  await renderForm({
    error: { field: "email", text: "Taken.", offline: false },
  });
  expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Taken.");
});

it("shows a failure of the whole form under it", async () => {
  await renderForm({
    error: { field: "form", text: "Can't reach it.", offline: true },
  });

  expect(screen.getByRole("alert")).toHaveTextContent("Can't reach it.");
});

it("leaves for the app on Not now", async () => {
  const { onNotNow } = await renderForm();

  fireEvent.click(screen.getByRole("link", { name: "Not now" }));

  expect(onNotNow).toHaveBeenCalledOnce();
  expect(await screen.findByText("The app")).toBeInTheDocument();
});

it("keeps the email and the name once refused, hides the passwords, and only goes back to Verdikt", async () => {
  const { onSubmit, onNotNow } = await renderForm({
    email: "sam@northwind.dev",
    refused: true,
    error: {
      field: "form",
      text: "Your account is ready, but this Mac still holds Alex Martin's work in Northwind.",
      offline: false,
    },
  });

  expect(screen.getByLabelText("Email")).toHaveValue("sam@northwind.dev");
  expect(screen.getByLabelText("Your name")).toHaveValue("Sam Rivera");
  expect(screen.getByLabelText("Your name")).toHaveAttribute("readonly");
  expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Confirm password")).not.toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Your account is ready, but this Mac still holds Alex Martin's work in Northwind.",
  );
  expect(
    screen.queryByRole("button", { name: /Create password and join/u }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("Not now")).not.toBeInTheDocument();

  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });
  expect(onSubmit).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("link", { name: "Back to Verdikt" }));

  expect(onNotNow).toHaveBeenCalledOnce();
  expect(await screen.findByText("The app")).toBeInTheDocument();
});
