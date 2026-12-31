---
status: accepted
---

# 0347 — A trigger is a tool Verdikt runs again and again

A user wants a flow to start when something happens elsewhere: a message, an issue, a failed build. Each service has its own API, its own idea of an event and its own way to sign in. Verdikt could hold a connector per service, receive webhooks, or let a script look.

**A trigger is a tool whose header says `trigger: true`.** Verdikt runs it at a rhythm and it prints the events it found, each with an id that names the change. Verdikt knows no service: the script does, the user or an agent writes it, and it gets its secrets as every tool does (ADR-0287). Verdikt keeps what a script would get wrong each time: which events were seen, whose changes count, how far it read, and when to try again.

**The tool looks, and Verdikt remembers.** Verdikt gives it the time to look from, ten minutes before the last good look, and drops what it has seen. A late event of a service is found that way, and a script needs no state. The price is an id that must be stable: one that moves starts the same work twice, and the tool guide says so.

**Nobody is asked, so nothing is assumed.** Only a version of the script the user trusted runs, a trigger with `confirm:` is refused, and a script that changed stops the trigger until the user has seen it. A look lasts 60 seconds at most. The exit code tells a refused key from a service that is down, as `sysexits` numbers them: the first stops the trigger, the second waits and tries again. Looks are not kept among the calls of the tool, which they would push out in two hours.

**Only a personal tool may start an automation.** A tool of the repo changes with the push of anyone. Trust covers most of that, since only the version the user trusted runs and a changed one stops and asks, but each such push would then stop the automations it starts until the user reads it again. Personal tools come first, being the simpler case. The level is stored with the trigger, so opening it later adds a rule and changes no row.

Set aside: connectors inside Verdikt, each a service to follow for ever; webhooks alone, which need an address the outside can reach and lose what arrives while the computer sleeps, though one may later wake a look sooner; a tool that stays running and streams its events, which has to be watched, restarted and caught up all the same.
