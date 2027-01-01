---
status: proposed
---

# 0349 — A remote that stays silent is waited for five seconds

[ADR-0290](0290-a-new-worktree-waits-ninety-seconds-at-most-for-the-remote-it-starts-from.md) lets a new task wait ninety seconds at most for the fetch of its remote. A remote that accepts a connection and never answers, such as a company git behind a VPN that dropped, costs those ninety seconds on every task, since nothing remembers the one before. This ADR proposes to remember it. Until it is accepted, ADR-0290 stands.

**A silent remote is waited for five seconds.** A remote is silent once a fetch of it failed after thirty seconds or more without one word from it: git is run with its progress, which it prints as soon as the remote prepares what it sends. Five seconds are enough for a fetch over SSH at 300 ms, so the first task after the remote is back still starts from what it holds.

**A slow link is not a dead one.** A fetch that was receiving when git ran out of time was heard, so its remote keeps its ninety seconds. Only the end of a fetch tells the two apart, two minutes at most after its start: a task made before that waits as today.

**The first word restores the ninety seconds.** Git's progress is read as it comes. One word from the remote ends the silence at once, for the very task that waits: past its five seconds it goes on waiting, up to ninety, and starts from what the remote sends. A fetch that still hangs from before says nothing about a remote that answered since. What is remembered is per repo and per remote, and is forgotten as the host stops.

**It is tried again all the while.** While a remote is silent, a new task runs a fetch of its own rather than join the one that hangs, which would not notice that the network is back. So does the user who writes in New task (ADR-0348), every ten seconds at most, so that a remote that is back is often known before the launch. The fetches that hang end after two minutes, as any fetch does.

**What fails at once is not silent.** A machine that is offline, or a remote that refuses, costs about a second and keeps its full wait, so that a network that comes back is used at once.

What is given up: a remote that was silent, and is back but takes more than five seconds to say its first word, lets a task start from the refs git has. So does a fetch that waits more than five seconds for the user, who left the question of the fetch before without an answer.

If accepted, this replaces, in ADR-0290, "After ninety seconds" by five for a silent remote, and "a fetch of the same remote already under way is joined", which no longer holds for one.

Set aside: no wait at all, which would start the first task after the network is back from old code; giving up on the first task after a few seconds with nothing received, since git says nothing while it connects and reads the list of branches, which a slow link can take longer to send, so that a slow remote and a dead one look the same; remembering it across restarts, since a network changes in between.
