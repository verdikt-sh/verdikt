---
status: accepted
---

# 0222 — A skill step reaches its MCP servers through a loopback gateway, behind a step token

A skill step of a flow may name MCP servers with `mcp:`, so its agent gets their tools and the next step does not. The servers are declared once, by name, as a local command or a remote URL. Their secrets and sign-ins must never reach the agent, the server or the flow file, and a local server must stop working once its step ends.

[ADR-0273](0273-flows-skills-and-mcp-servers-come-from-the-repo-or-the-user.md) replaces where servers are declared, and "MCP servers for a personal flow" in what is set aside: a repo and the user each have a file, every flow sees both, and the repo's declaration wins a name.

**Servers are declared in `mcp.yaml`, and the later file wins a name.** A repo declares its servers in `.verdikt/mcp.yaml`, read at the repo's base commit like its flows, or in its working tree for a draft; the organisation plugin declares its own in the `mcp.yaml` at its root. A project flow sees both, the repo's winning a name it shares with the organisation; an organisation flow sees the organisation's; a personal flow sees none. A server name a skill step uses that its flow cannot see, or `mcp:` on any other kind of step, is a flow problem at load, so the flow is not launchable.

**The declarations are frozen in the flow snapshot.** Each skill step of a run keeps the declarations of the servers it names as they were at launch: a later edit of an `mcp.yaml` changes no run.

**A local server's command is trusted like a script.** The command, args and secret names of every local server a repo or the organisation declares are asked at the start question ([ADR-0205](0205-a-flow-start-asks-once-for-every-untrusted-script.md)), as `<mcp.yaml>#<name>` of the folder that declares it, and asked again once they change. A flow does not start while one is not approved.

**A step grant opens when the step opens and closes when it ends.** When a skill step that names servers opens, the flow module asks the MCP server module for a step grant: a random 32-byte step token that the MCP gateway on `127.0.0.1` makes when it admits the step for those servers only, and keeps only as its sha256 digest; the grant keeps no token, only the way to revoke it. The agent gets a `--mcp-config` built for that one start, with one `http` entry per server pointing at the gateway and an `Authorization` header that names `${VERDIKT_MCP_TOKEN}`; the token itself is in the session's environment, never in the arguments or the config. When the step ends, is interrupted, or its session closes, the grant is revoked: the gateway forgets the token and the local servers stop. A grant that fails half-way stops what it started.

**Local servers run on this device, as owned processes.** Each starts from its declared command, in the step's worktree, with the flow secrets its declaration names in its environment and nothing else secret; its process belongs to an `mcp-server` owner keyed by the session, so a crash or a shutdown reaps it. The gateway forwards each JSON-RPC message to it over stdio.

**Remote servers are reached with OAuth, and their sign-in stays on this device.** A remote server is declared by an `https` URL (`http` only on the loopback address) and takes no secrets. Before launch, the start question lists each remote server not signed in yet; signing in opens the authorization page in the browser and waits, five minutes at most, for its redirect to a loopback `/callback` that carries the random state of that sign-in (a wrong state is ignored, not fatal). The PKCE verifier stays in memory; the issuer the redirect names is checked against the one discovered. The client registration and tokens are kept in the encrypted secret store under `mcp:sign-ins`, never on the Verdikt server nor in the flow file, and renewed a minute before they expire; a server whose token expired and cannot be renewed counts as not signed in. When the kept sign-ins cannot be read, none is written over them. The gateway adds the sign-in's bearer to each request it forwards; the step token is never forwarded, and redirects and server-initiated messages are refused.

**Nothing secret is logged.** A failed sign-in, renewal or server logs only the server's URL or name and the error's name.

Set aside: MCP servers for script steps; a connector layer above MCP; signing in once for a whole organisation; MCP servers for a personal flow.
