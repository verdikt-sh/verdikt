import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  type ConnectError,
  ConnectForm,
} from "~/features/settings/components/connect-form";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

const UNREACHABLE = {
  field: "server",
  text: "Can't reach verdikt.northwind.dev. Check the address and your network, then try again.",
  offline: true,
} satisfies ConnectError;

type Props = Partial<React.ComponentProps<typeof ConnectForm>>;

function showForm(props: Props = {}) {
  const onConnect = props.onConnect ?? vi.fn();
  render(
    <ConnectForm
      onConnect={onConnect}
      pending={props.pending ?? false}
      error={props.error ?? null}
      failedBefore={props.failedBefore ?? false}
    />,
  );
  return onConnect;
}

it("asks for a server, an email and a password", () => {
  showForm();

  expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  expect(screen.getByLabelText("Server")).toHaveAttribute(
    "placeholder",
    "https://verdikt.your-company.com",
  );
  expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
  expect(
    screen.getByText(
      "Disconnect at any time: your tasks come back to Personal.",
    ),
  ).toBeInTheDocument();
});

it.each([
  { when: "before an attempt", error: null },
  {
    when: "beside a form error",
    error: { field: "form", text: "It did not connect.", offline: false },
  },
] satisfies { when: string; error: ConnectError | null }[])(
  "says $when that conversations are copied to the server (ADR-0112)",
  ({ error }) => {
    showForm({ error });

    expect(
      screen.getByText(
        "The conversations of the organization's tasks are copied to its server, unless it turned the copy off. No other member sees them.",
      ),
    ).toBeInTheDocument();
  },
);

it("keeps what is typed, and offers Connect while no attempt failed", () => {
  showForm();

  fireEvent.change(screen.getByLabelText("Server"), {
    target: { value: "https://verdikt.example.com" },
  });

  expect(screen.getByLabelText("Server")).toHaveValue(
    "https://verdikt.example.com",
  );
  const connect = screen.getByRole("button", { name: /^Connect/ });
  expect(connect).toBeEnabled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("reports what was typed on Connect, even an address without a scheme", () => {
  const onConnect = showForm();
  fireEvent.change(screen.getByLabelText("Server"), {
    target: { value: "verdikt.northwind.dev" },
  });
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "alex@northwind.dev" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "correct-horse" },
  });

  fireEvent.click(screen.getByRole("button", { name: /^Connect/ }));

  expect(onConnect).toHaveBeenCalledExactlyOnceWith({
    server: "verdikt.northwind.dev",
    email: "alex@northwind.dev",
    password: "correct-horse",
  });
});

it("greys the button out while the attempt runs", () => {
  showForm({ pending: true });

  expect(screen.getByRole("button", { name: /^Connect/ })).toBeDisabled();
});

it("offers Try again once an attempt failed", () => {
  showForm({ failedBefore: true, error: UNREACHABLE });

  expect(screen.getByRole("button", { name: /^Try again/ })).toBeEnabled();
});

it("says a server error under the Server field, which it marks invalid", () => {
  showForm({ error: UNREACHABLE, failedBefore: true });

  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent(UNREACHABLE.text);
  expect(screen.getByLabelText("Server")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(screen.getByLabelText("Server")).toHaveAccessibleDescription(
    UNREACHABLE.text,
  );
  expect(screen.getByLabelText("Email")).not.toHaveAttribute("aria-invalid");
});

it("says a refused sign-in under the email and the password, which it marks invalid", () => {
  const text = "Wrong email or password for verdikt.northwind.dev.";
  showForm({
    error: { field: "credentials", text, offline: false },
    failedBefore: true,
  });

  expect(screen.getByRole("alert")).toHaveTextContent(text);
  expect(screen.getByLabelText("Email")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(text);
  expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(text);
  expect(screen.getByLabelText("Server")).not.toHaveAttribute("aria-invalid");
});

it("says a form error in its foot, and marks no field", () => {
  const text =
    "Verdikt can't keep your sign-in in the keychain, so it did not connect.";
  showForm({ error: { field: "form", text, offline: false } });

  expect(screen.getByRole("alert")).toHaveTextContent(text);
  for (const label of ["Server", "Email", "Password"]) {
    expect(screen.getByLabelText(label)).not.toHaveAttribute("aria-invalid");
  }
});

it("connects with ⌘↵ from anywhere in the form, without showing it in the button", () => {
  const onConnect = showForm();
  fireEvent.change(screen.getByLabelText("Server"), {
    target: { value: "https://verdikt.example.com" },
  });

  fireEvent.keyDown(screen.getByLabelText("Server"), {
    key: "Enter",
    code: "Enter",
    metaKey: true,
  });

  expect(onConnect).toHaveBeenCalledExactlyOnceWith({
    server: "https://verdikt.example.com",
    email: "",
    password: "",
  });
  expect(screen.getByRole("button", { name: /Connect/ })).toHaveTextContent(
    /^Connect$/u,
  );
});

it("sends nothing on ⌘↵ while it is already connecting", () => {
  const onConnect = showForm({ pending: true });

  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  expect(onConnect).not.toHaveBeenCalled();
});
