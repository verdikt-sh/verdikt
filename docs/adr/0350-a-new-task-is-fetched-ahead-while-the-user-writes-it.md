---
status: proposed
---

# 0350 — A new task is fetched ahead while the user writes it

[ADR-0290](0290-a-new-worktree-waits-ninety-seconds-at-most-for-the-remote-it-starts-from.md) has every new task fetch right before its worktree is made, and the agent waits for it. Over SSH, 100 ms away, that fetch is nine tenths of the wait, nearly all of it spent connecting, while the user has just spent seconds writing the prompt. This ADR proposes to fetch during those seconds. Until it is accepted, ADR-0190 and ADR-0290 stand.

**The first key asks for the fetch.** When the user changes the prompt or an input in New task, the page calls `RepoService.fetchAhead` for the repo and the start branch on screen, and expects no answer. It asks again at most every five seconds while the user goes on writing, and at once when the repo or the branch changes after that. Opening New task still calls nothing, and neither does a flow that runs in the checkout.

**A fetch ahead spares the new task its own for ten seconds, counted from its start.** `RepoService.freshStart` returns at once when the remote it needs was fetched ahead, with success, less than ten seconds ago. When one that started in those ten seconds is still under way, the new task runs its own fetch beside it, and starts with the first of the two to succeed, so a fetch ahead that hangs never holds a launch back. The start is what counts, since a remote says what it holds as the fetch begins. The clock is the wall clock, so a laptop that slept has nothing fresh. Only a fetch ahead counts: a task made by a command or an automation, or a worktree made again, right after the fetch of another task, still fetches as today.

**Ten is the smallest window that holds.** A task is spared when the window covers the time since the last ask, up to five seconds, and a pause to read the prompt again before the launch. Ten seconds spare the whole fetch after a pause of four seconds, even over SSH at 300 ms, where a fetch takes four seconds. Five seconds would spare a third of it at 100 ms and a sixth at 300 ms, by simulation; twenty would only add the pauses of more than five seconds. The cost is a dozen fetches for a minute of writing.

**A fetch ahead asks the user nothing it can avoid.** Nobody submitted anything yet, so it runs with no password prompt, no askpass program, no dialog of a credential helper that can do without, and SSH in batch mode without the keys of a security key, which want a touch. Of the SSH agents, it uses only the one of macOS, which answers alone: another one, such as that of a password manager, may ask before each use and does not say so. A user of those is not fetched ahead unless a key file does, and waits as before. What it cannot prevent is an agent named in the SSH command the user gave git, a key added to the agent of macOS with a confirmation, a keychain that is locked, and a proxy command that opens a browser. The fetch at the start of the host already meets them for every repo.

**A failure costs the new task nothing.** A fetch ahead that failed is not repeated for five minutes and says nothing on screen; the new task runs its own fetch, which may ask, with the ninety seconds of ADR-0290.

What is given up: the commit a new task starts from was the newest when it was launched, and becomes one the remote held at most ten seconds before. A branch merged in those seconds is missing from the worktree.

If accepted, this replaces:

- in ADR-0290, "A new task fetches right before its worktree is made" becomes "unless it was fetched ahead", "The five minutes never skip it" stays true, "a fetch of the same remote already under way is joined" no longer covers a fetch ahead, and "opening New task still calls nothing" is completed by what the first key calls;
- in ADR-0190, "a fetch New task asks for as it opens, which puts a host call on a path that must have none", set aside there, stays set aside: the call comes with the first key, and nothing waits for it.

Set aside: accepting any recent fetch, which would hide what a command just merged before it creates the next task; keeping the SSH connection open between two fetches, which overrides the user's own SSH settings and does nothing over HTTPS; a refresh on a timer for a prompt left alone, which fetches for a user who may have left.
