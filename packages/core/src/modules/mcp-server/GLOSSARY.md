# MCP server

The MCP servers a skill step of a flow may give its agent, declared by name in a repo's `.verdikt/mcp.yaml`, shared through Git, or in the user's own `~/.verdikt/mcp.yaml`, offered in every repo of this device; a name in both goes to the repo's. `McpServerService` reads the repo's file, at the commit of the base ref or of the **Start branch** like the flows (ADR-0268) in its working tree for a draft, or in the worktree of a task that runs a flow again (ADR-0279), and `McpCatalogDomainService` merges the files a flow sees, the later one winning a name. `McpApprovalService` builds the **Server approval** of a local server, which the flow module asks the user to trust and a step grant checks again (ADR-0235). For each skill step that names servers it opens a **Step grant**: an **MCP gateway** on this device that the step's agent reaches with a **Step token**, and that starts the local servers and forwards to the remote ones with the token of their **Sign-in** (ADR-0222).

## Language

**MCP server**:
A program that gives an agent tools over the Model Context Protocol, declared once by name and given only to the skill steps that name it.
_Avoid_: connector, tool server, integration

**MCP declarations**:
The MCP servers one place declares for the flows that can see it, with the problem of its file when it does not read.
_Avoid_: MCP config, server list

**Local MCP server**:
An MCP server this device starts from a command the user approved, with the flow secrets its declaration names in its environment.
_Avoid_: stdio server, command server

**Remote MCP server**:
An MCP server reached at an `https` URL, which the user signs in to with OAuth.
_Avoid_: HTTP server, hosted server

**Server approval**:
What the user approves of a local MCP server: its command, args and secret names, and the text of each file they name in the folder it runs in, and for a server of the user's own file the code it names elsewhere on the device, or the SHA-256 of one that cannot be shown.
_Avoid_: server trust, command approval

**Server secret**:
A flow secret the declaration of a local MCP server names, handed to its environment and never to the agent.
_Avoid_: server env, server credential

**Step grant**:
The MCP servers one skill step may use, open from the moment the step starts until it ends.
_Avoid_: MCP session

**Step token**:
The secret that admits the agent of one step grant to the MCP gateway.
_Avoid_: MCP token, gateway key

**MCP gateway**:
The HTTP endpoint on the loopback address through which the agent of a step reaches the servers of its step grant, and nothing else.
_Avoid_: MCP proxy, bridge

**Sign-in**:
What a remote MCP server gave this device to act for the user: its OAuth client registration and tokens.
_Avoid_: login, OAuth session, credentials
