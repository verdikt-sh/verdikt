---
status: accepted
---

# 0310 — Every procedure has a card that gives its command

Everything a person does in the app is to be possible from a shell, for them and for the agents that work for them. A command line written beside the app falls behind it: each new procedure is one more thing to remember, and nobody notices the one that was forgotten.

**Each procedure of the contract has a card, and forgetting it does not compile.** `packages/sdk/src/<module>.commands.ts` sits beside `<module>.contract.ts` and gives, for each procedure, the command that reaches it, its help, an example and its effect. `CommandsOf<Contract>` asks for one card per procedure and refuses a card with no procedure; the host then needs one runner per command. The rule `procedure-has-a-command` says the same in words, for whoever adds a procedure without knowing any of this, and refuses two cards with one command.

**A procedure without a command says why.** Two reasons exist: `window`, for what only moves the page, and `plumbing`, for what the page needs to work and nobody would ask for. A procedure that another command calls is `partOf` that command, and still declares its own effect.

**An effect is one of three: read, act, ask.** Ask covers what cannot be undone, what widens rights, and what answers in the user's place. The card holds the effect, so a procedure cannot be harmless in one command and sensitive in another. What the effect does is in [ADR-0312](0312-one-question-before-the-first-write.md).

**The cards are the only place where a command is described.** `verdikt help`, the search in it, the completion and the page of `docs/` are all printed from them. They import types only, and `commands.ts` is its own entry of the package, so the page never loads them and the client starts without a schema library.

**Words that are not a command lead to one, by meaning before spelling.** A noun or a verb people use for the same thing (`rm`, `ls`, `run a flow`) gives the command that does it, and only then does a near typo. An agent that guesses gets the right line in one try, where the closest spelling gave it another command.

**A runner plans, the host does.** A runner reads what it needs, then gives the list of the calls it wants, each a procedure with its input. It writes nothing itself: a write during the plan is refused. Most commands need no code, since the card says how the words fill the input.

Rejected: a command generated from each procedure name, which gives 200 commands nobody can guess and hides none of the plumbing; a list kept by a test, which tells about the gap after the fact; decorating the contract itself, which would ship the help to the page.

Consequences: adding a procedure costs one card. A change of the contract can break a script of a user, so a command keeps its words when the procedure behind it moves.
