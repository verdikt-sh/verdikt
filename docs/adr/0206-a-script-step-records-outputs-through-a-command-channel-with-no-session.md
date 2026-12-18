---
status: accepted
---

# 0206 — A script step records outputs through a command channel with no session

A script step ([ADR-0204](0204-a-flow-step-runs-a-script-frozen-at-launch.md)) must hand values, such as the URL of a pull request it opened, to the steps after it. The session module now opens a command channel for the life of the script: the hook receiver admits a token tied to no session, the script calls the agent command with `output key=value`, the session module holds the rules of a step output and the last value of a key wins, and the channel is closed and its token revoked when the script ends. The outputs are kept on the step run and given to each later script step on its standard input. A channel token gets nothing else of the receiver, no hook report, friction nor diagnostics, and a session's token cannot record an output. This is hard to reverse: the hook receiver no longer means one token per session, and every route it adds must say which of the two tokens it takes.

Set aside: a file the script writes in the worktree, which a commit can pick up and two rounds can race on; reading outputs from the script's standard output, which mixes its log with its data; a second receiver for scripts, another server and port to keep beside the one the agent command already reaches.
