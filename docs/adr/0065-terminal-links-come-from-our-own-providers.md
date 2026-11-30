---
status: accepted
---

# 0065 — Terminal links come from our own providers

xterm finds the links of a terminal two ways: OSC 8, which the program marks itself and xterm reads through its `linkHandler`, and the plain addresses in the text, which `@xterm/addon-web-links` used to find. That addon never links an address whose domain is written in another alphabet: it checks the text against the host `URL` gives back, which is always in punycode. Those are the addresses whose real name the user most needs to see before opening them.

**Decision: the page finds the plain addresses itself, with a link provider of `features/terminal/lib/xterm-links.ts`, and one rule serves both sources.** The provider reads the logical line under the pointer, wrapped rows joined, only when xterm asks on hover, never while output is written. OSC 8 keeps xterm's `linkHandler`, which calls the same rule: http and https only, the host shown in punycode with a warning when one of its labels is punycode (`xn--`), that is when its real name is written in another alphabet, and opened on ⌘-click on macOS, where Ctrl-click works too (Ctrl-click alone elsewhere). `@xterm/addon-web-links` is removed.

**Paths are links too, from a second provider registered after the web one**, which skips every word that holds an address (`scheme://`), so a path inside an address is never linked on its own, even where the web link stops early. A path is found by its shape alone, a `/` and a file name with an extension or a hidden file, with an optional `:line`, `:line:column` or `(line,column)`; nothing asks the host whether the file exists before the click. It is bounded by the task's worktree twice: the page links only a relative path whose `..` stay inside it, or an absolute path under its root, so a card never promises what cannot open; the host's `openIn.openFile` then checks the real path again and answers `not-found` for anything outside (ADR-0062). The page reaches the file through one passage, `useOpenPath` in `apps/web/src/hooks/use-open-path.ts`, which names where the path opens and opens it: today the default editor, and the right panel once it can show the file.

We accept owning the code that joins wrapped rows and maps text back to cells, wide characters included, which the addon kept private.

Rejected: asking the host whether each path exists before underlining it, a call per hovered row that needs a procedure the host does not have; linking every absolute path and letting the host refuse it, a card that promises an editor and then says the file is not there.

Also rejected: keeping the addon for ASCII addresses and adding a provider for the others, which gives one link two code paths; comparing the written host with the parsed one to spot a look-alike, which warns for harmless ASCII forms such as `http://0x7f.1`; looking for a non-ASCII letter in the written host, which misses a host written with percent escapes (`https://%D0%B0pple.com`) and warns for fullwidth ASCII letters that stand for plain ones (`https://ａpple.com`).

[ADR-0130](0130-a-path-link-shows-its-file-in-the-reader.md) replaces where a path link opens: a ⌘-click shows the file in the reader, after `document.checkPaths`.

[ADR-0131](0131-a-terminal-link-opens-on-a-command-click-alone-on-macos.md) replaces the Ctrl-click that opened a link on macOS too: a link opens on a ⌘-click alone there.
