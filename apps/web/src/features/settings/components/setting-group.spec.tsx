import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";

it("names the group after its title, with its note and its action beside it", () => {
  render(
    <SettingGroup
      title="Members"
      note="3"
      action={<button type="button">Invite</button>}
    >
      <SettingNote>Nobody yet.</SettingNote>
    </SettingGroup>,
  );

  const group = screen.getByRole("region", { name: "Members" });
  expect(
    within(group).getByRole("heading", { level: 2, name: "Members" }),
  ).toBeInTheDocument();
  expect(group).toHaveTextContent(/^Members3InviteNobody yet\.$/u);
});
