---
status: accepted
---

# 0266 — The user can change each shortcut, and the main process follows the keymap

Amends [ADR-0024](0024-fixed-shortcuts-are-decided-in-the-main-process.md): the main process still decides every chord, but a chord is no longer fixed. Amends [ADR-0075](0075-a-fixed-shortcut-that-replaces-a-menu-role-moves-that-roles-accelerator.md) and [ADR-0148](0148-on-linux-a-shortcut-is-ctrl-and-ctrl-shift-where-the-terminal-needs-ctrl.md) on when Close Window moves.

Users come with habits from their editor and with chords another app already takes, so a command whose chord they cannot change is a command they lose. A changed chord must still work in the terminal, never answer for two commands, and show everywhere the app names it.

**The registry keeps the defaults, and a preference holds only what differs.** `shortcuts` is one preference ([ADR-0025](0025-a-preference-is-one-row-of-a-table-only-the-host-has.md)): for each platform, a list of chords per shortcut the user changed, empty for one they cleared. `keymapOf(platform, changes)`, a pure function of the SDK, gives the **Keymap**: the chords of every shortcut as they stand. The main process, the menu, the page's hints and the terminal each work it out from the same preference, so none keeps a copy the others can miss. A new shortcut is still one entry of the registry.

**No two commands share a chord, whatever the preference holds.** `keymapOf` ignores an unknown id, a fixed shortcut, and a chord the menu, the system or the terminal keeps; the user's chords win over the defaults; of two user chords that collide, the first in the registry's order stays. The page asks before it takes a chord from another command, also when a reset would. Seven shortcuts stay fixed: the two runs of digits, and those decided where the focus is (Esc, ⌘↵, U, the terminal's copy and paste).

**The host announces the preference to the main process**, when it is ready and at each change, as it does the theme. Until then the defaults act, so for the time the host takes to start a changed chord does nothing yet. Keeping a second copy in the main process would remove that delay and could disagree with the database.

**The main process records a new chord too.** The page asks for a recording when a shortcut is clicked; from then on every key of that window is held back and sent to the page as a press, so none reaches a command, the menu or the terminal. A recording ends when the page says so, on Tab, which passes, when the window loses the focus, and when the page reloads or dies. The repeats and the release of a recorded key stay held back afterwards.

**A recorded chord follows its character or its place, as the defaults do.** A letter and plain punctuation follow the character typed; a digit, a named key, a chord with Option and shifted punctuation follow the key's place, and yield the letters typed there on another layout, and the characters the menu or the terminal keeps under the same modifiers, such as zoom's `+`. A chord the page accepts is always in the Keymap and fires for the press that recorded it: tests replay every chord a user can record on eight layouts, those with a plain `+` key among them.

**Close Window has ⌘W whenever no shortcut does.** It sits on ⇧⌘W while a shortcut holds ⌘W, and goes back to the macOS default once the user moves or clears it. On Linux it stays on Ctrl+Shift+Q, since Ctrl+W closes a tab in every other app and closing the last window quits this one.

A command left without a chord stays in the command menu, which lists there those it does not name otherwise. Chosen there it always acts, even where its key would yield to the terminal, as Close the tab does.

Set aside: recording in the page, which loses the chords the main process or the menu takes first; storing the whole keymap, which would freeze today's defaults for everyone who changed one chord; letting the user take a chord from the menu or the system, which macOS answers before the app or which would cost them Copy or Quit.

We accept that the user who clears the command menu's own chord gets it back from Settings only, and that a stored preference whose shape is broken falls back to the defaults as a whole.

[ADR-0305](0305-a-user-can-give-a-control-chord-to-a-shortcut-on-macos.md) says which ⌃ chords a user can record on macOS.
