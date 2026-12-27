---
status: accepted
---

# 0067 — Command menu search runs in the page with our own matcher

⌘K searches the names of tasks, sessions pages and documents, on every keystroke, under 16 ms with 5,000 tasks and 20,000 documents, without asking the host anything when it opens. cmdk ships a filter, `command-score`, that scores subsequences: it tolerates no bounded typo, ranks oddly (cmdk issues #421 and #425), and still costs a score per item. The product rule is precise: every word of the query must start a word of the name, or come within one edit of it from four letters and two from eight.

**Decision: cmdk is the menu's shell only, with `shouldFilter={false}`; the search is ours, in `apps/web/src/lib/match.ts`, pure and without React.** The rule:

- case and accents are folded, the query is cut at spaces and its words may come in any order;
- a word matches the start of a word of the name, a word of the name starting after a space or any punctuation;
- otherwise it may be one edit away from four letters and two from eight, compared with the start of the name's word, and swapping two neighbouring letters counts as one edit;
- a word with a typo keeps its first letter, and a word holding a digit takes no typo at all, so `postgres 71` does not find Postgres 17;
- a row may also match on a context, its task's name for a session or "Settings" for a section of the settings, and each word goes to its best place, an exact word before a typo and the row's own name before its context; a row found by its context alone counts, so a session answers to its task's name;
- results rank by band, all words exact in the name, then a word in the context, then a typo, and inside a band a row with a word in its own name before a row found by its context alone, then by the most recent activity, then by the order of the list, and each group keeps its cap (5 tasks, 4 sessions, 4 pages).

The guards against a palette that lags are part of the decision. The index of a list is built once and kept in a `WeakMap` keyed by the list itself, then by the source's `candidate` function, so two sources reading the same list never share an index, TanStack Query's structural sharing keeps it as long as nothing changed, and no keystroke rebuilds it; a source's `candidate` is therefore a stable function, never one made at render. A mask of the characters each name holds skips a candidate before any comparison. The edit distance is bounded and banded, and stops as soon as a row exceeds the limit. `search` returns the number of character comparisons it made, and a unit test holds a ceiling per keystroke on 35,000 synthetic candidates and checks that twice the corpus costs no more than twice the work. There is no debounce, so no result is ever stale. The first opening is prepared too: the key glyphs the app's font does not hold (⌃ ⌥ ⌘ ⇧ ↵) are laid out once in a real `Kbd`, in an idle moment after the menu's chunk loads, because the first system font fallback costs about 25 ms, which otherwise lands in the keystroke that opens the menu. Opening asks the host nothing because the menu reads what the page already holds: a component that mounts does not read the server again, which the root of the app reads again at each change and when the window takes the focus, and the worktree of the task on screen counts as read for as long as its page waits before reading it again.

Rejected: `command-score`; Fuse.js, a dependency and a second index for a rule the product fixes word for word; subsequence matching, which the rule does not do and which lets `po` find "Toggle theme"; and SQLite FTS5 in the host, which tolerates no typo and puts a host call on each keystroke.
