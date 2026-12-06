---
status: accepted
---

# 0165 — A task's sidebar row opens its task view

This partly replaces ADR-0159, at one path of its rule on the Last session: "its row in the sidebar" no longer leads to that session. The rest of ADR-0159 stands, the Last session included. Used every day, leading the row to the Last session made the sidebar read as a broken link: a task's row and the sessions listed under it all led to a session, and nothing in the sidebar led to the task view, which the user could only reach through a session's header or Back.

**A task's row in the sidebar always opens its task view**, by a click or by Enter, whatever its Last session. Its sessions, listed under the row, still open each session, and coming back to the task still brings its panel back as it was left. The other paths that open a task without naming a session (its card on the Board, ⌘1-9, ⌘K) still lead to its Last session while the task still holds it, as ADR-0159 says.

Rejected: keeping the row on the Last session, which leaves the task view out of reach from the sidebar; and moving the Board card, ⌘1-9 and ⌘K to the task view at the same time, which nothing reported as wrong and which a person can still decide on its own.
