import { expect, it } from "vitest";

import { withTheme } from "./page-theme.js";

it("names the light and the dark theme on the page before its first script and stylesheet", () => {
  const page = '<!DOCTYPE html>\n<html lang="en">\n  <head></head>\n</html>';

  expect(
    withTheme(page, { mode: "dark", lightTheme: "paper", darkTheme: "nord" }),
  ).toBe(
    '<!DOCTYPE html>\n<html data-light-theme="paper" data-dark-theme="nord" lang="en">\n  <head></head>\n</html>',
  );
});
