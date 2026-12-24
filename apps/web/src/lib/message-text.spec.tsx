import { expect, it } from "vitest";

import { messageText } from "~/lib/message-text";

it("fills each named value into the text of its code", () => {
  expect(
    messageText("SCRIPT.EXITED", {
      file: "launch.sh",
      code: "3",
      seconds: "1.2",
    }),
  ).toBe("launch.sh exited with code 3 after 1.2s");
});

it("gives the text as it is when the code takes no value", () => {
  expect(messageText("SHELL.ENDED")).toBe("The shell ended.");
});
