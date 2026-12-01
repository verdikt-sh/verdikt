import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { SharingPaused } from "~/components/sharing-paused";

const PAUSE = {
  version: "0.1.0",
  neededVersion: "0.4.0",
  organisation: "Northwind",
} as const;

const OWN_WORK =
  "Your own tasks, documents and comments keep working on this device. The banner above says which version to get.";

it("says what is paused and that this version of Verdikt can no longer talk to the server", () => {
  render(
    <SharingPaused
      title="The member list is paused"
      pause={{ ...PAUSE, outdated: "app" }}
    />,
  );

  expect(screen.getByText("The member list is paused")).toBeInTheDocument();
  expect(
    screen.getByText(
      `It needs Northwind's server, and this version of Verdikt can no longer talk to it. ${OWN_WORK}`,
    ),
  ).toBeInTheDocument();
});

it("says the server is too old when the server is the side behind", () => {
  render(
    <SharingPaused
      title="The member list is paused"
      pause={{ ...PAUSE, outdated: "server" }}
    />,
  );

  expect(
    screen.getByText(
      `It needs Northwind's server, and that server is too old for this Verdikt. ${OWN_WORK}`,
    ),
  ).toBeInTheDocument();
});

it("is not a live region: it says a lasting state, announced by the banner", () => {
  render(
    <SharingPaused
      title="The member list is paused"
      pause={{ ...PAUSE, outdated: "app" }}
    />,
  );

  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("takes the title it is given", () => {
  render(
    <SharingPaused
      title="Board is paused"
      pause={{ ...PAUSE, outdated: "app" }}
    />,
  );

  expect(screen.getByText("Board is paused")).toBeInTheDocument();
});

const COLLEAGUES =
  "Your colleagues' documents come from the server. Your own tasks keep working on this device. The banner above says which version to get.";

it("says where a member's documents come from on a member's task", () => {
  render(
    <SharingPaused
      title="Léa's task is paused"
      pause={{ ...PAUSE, outdated: "app" }}
      about="member"
    />,
  );

  expect(
    screen.getByText(
      `It needs Northwind's server, and this version of Verdikt can no longer talk to it. ${COLLEAGUES}`,
    ),
  ).toBeInTheDocument();
});

it("says the server is too old on a member's task when the server is behind", () => {
  render(
    <SharingPaused
      title="Léa's task is paused"
      pause={{ ...PAUSE, outdated: "server" }}
      about="member"
    />,
  );

  expect(
    screen.getByText(
      `It needs Northwind's server, and that server is too old for this Verdikt. ${COLLEAGUES}`,
    ),
  ).toBeInTheDocument();
});
