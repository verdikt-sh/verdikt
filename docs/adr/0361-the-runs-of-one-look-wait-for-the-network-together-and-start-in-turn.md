---
status: proposed
---

# 0361 — The runs of one look wait for the network together and start in turn

[ADR-0309](0309-a-schedule-runs-its-latest-time-once-and-tells-the-ones-it-missed.md) launches the runs of one look one after the other, "so that a morning when many are due does not fetch, check out and start everything in the same second". Most of a launch is spent waiting for a git server, which costs this computer nothing: over a remote that answers in 1.5 seconds, the tenth agent of a morning starts after more than half a minute, and one remote that never answers holds all those after it for two minutes. This ADR proposes to take that wait out of the line. Until it is accepted, ADR-0309 stands.

**The runs of one look fetch together, and everything else stays in turn.** Once the repo of a run is fetched, the run waits for its turn, and in its turn its flow is read and checked, its worktree is checked out and its task is made. One run of a look has the turn at a time, as before, so what weighs on the processor and the disk never comes all at once.

**A free turn goes to the first automation created, among those whose fetch is done.** A free place among the fetches goes to the first created too. Before it takes a free turn, or a free place among the fetches, a run lets the ones created before it pass for a quarter of a second at most. So when the remotes answer alike, the runs start in the order the automations were created, as before. One whose remote is slow or silent loses its place to those that are ready, and takes the next free turn once its fetch ends. Two runs of one automation still keep their order.

**Four fetches at once for one git server, and each server apart.** An OpenSSH server starts to refuse connections at random when ten are still signing in (`MaxStartups`), and a self-hosted one is shared with the rest of the team. Four leave it more than half of that, and still bring the repos faster than one run after another can start from them while a fetch takes less than two seconds or so. Servers are counted apart, by the host in the remote of the automation, so that a company server behind a VPN that dropped holds only its own repos. Remotes with no host share one count.

**A fetch that failed is tried once more, five seconds later, without a turn.** One after the other, the later runs gave the network time to come back when a computer wakes. Together they would all fail in the same second, and start from old code. After the second failure the run starts from the refs git has, as [ADR-0290](0290-a-new-worktree-waits-ninety-seconds-at-most-for-the-remote-it-starts-from.md) says.

**A paused automation is checked again the same way.** Its check, which fetches, counts among the four and holds no turn, and the run that follows waits for a turn as any other.

**A run that still waits when the app stops stays written as starting**, and the next start of the app takes it up, as ADR-0308 says. One that was changed or removed meanwhile is read again in its turn, and fetches again outside it if it still has to start.

What is given up: when the remotes do not answer alike, the order of the starts depends on them, and on a morning with many automations their agents start closer together.

If accepted, this replaces, in ADR-0309, "The runs of one look launch one after the other, in the order the automations were created".

Set aside: launching everything together, which ADR-0309 refused for what it costs the computer; keeping the strict order of creation, where one silent remote holds every agent after it; letting the first run that is ready start at once, which mixed the order of nine mornings in ten, for fetches that end a few milliseconds apart; one count for all servers, where four repos of a silent server hold those of every other.
