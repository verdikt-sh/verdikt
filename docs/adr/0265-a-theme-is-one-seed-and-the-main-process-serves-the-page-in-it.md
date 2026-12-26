---
status: accepted
---

# 0265 — A theme is one seed, and the main process serves the page in the one chosen

The app had two looks, Light and Dark, and one preference to pick between them. It now has eighteen themes, ten dark and six light beside those two, and a theme must reach everything the app draws: the page, the terminal, the code, the diagrams, the window behind them. This adds to ADR-0026, whose path stays: the host announces, the main process sets and mirrors.

**The user picks a mode, a light theme and a dark theme.** The mode is the preference that existed, still stored as `theme`; `lightTheme` and `darkTheme` join it as two more rows (ADR-0025). The mode, or the operating system under System, decides which of the two applies. One preference naming a single theme was set aside, since System would have nothing to switch to. A stored name the app does not know reads as the default, so a theme can be removed.

**A pick is one write.** Picking a theme of the mode the app is not in also moves the mode, unless it follows the system. `preference.pickTheme` takes the name of the theme alone, and the host writes both rows in one transaction, so a refusal leaves both as they were and one retry picks both again. Two writes from the page were set aside: the host could keep one and refuse the other.

**A theme is one seed.** An entry in `scripts/themes/dark-seeds.mts` or `light-seeds.mts` gives a background, a foreground, a brand and a few inks, and `pnpm themes:generate` draws every token from it, moving an ink until it passes the contrast `pnpm lint:token-contrast` asks. It writes the stylesheet, the list the page and the host read, and the names the core accepts. A check redraws them and refuses a file that differs. The palettes that come from other projects are credited in the third-party notices of the app, and a test refuses a theme that is neither ours nor credited. Light and Dark stay written by hand in `apps/web/src/index.css`, and a theme holds only the tokens that differ from the one of its mode.

**The page wears both themes, and the mode still decides.** `<html>` carries `data-light-theme` and `data-dark-theme`, and the stylesheet applies the first without the `dark` class and the second with it. `apps/web/public/color-scheme.js` therefore does not change, and a switch of the operating system repaints with no script knowing the themes.

**The main process writes the two names in the document it serves.** `HOST_THEME` and `boot-config.json` hold the mode and both themes, and a file from before reads as Light and Dark. The main process paints the window's background from them and adds the two attributes to `index.html` as it answers the page's request, so the first paint is right, reloads included. The page then follows the preferences it holds, so a pick shows before the host answers. In development Vite serves the document, and a chosen theme shows only once the preferences are read; we accept that flash.

**The themes ship in the first stylesheet.** They weigh about 7 kB of its 32.5 kB compressed, read from the local disk. One file per theme was set aside: the first paint would wait for a second file, and a preview on hover for a load.

Rejected: a copy of the names in the page's `localStorage`, for the reason ADR-0026 gives; passing them in the arguments of the preload, which a reload would read stale; and asking the main process synchronously from the preload, which blocks the page.
