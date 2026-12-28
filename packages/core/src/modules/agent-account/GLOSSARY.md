# Agent account

Says which account the agents of this device work with. Each **Space** has one **Agent account** per [Agent](../agent-provider/GLOSSARY.md) that offers accounts, and a session starts with the one its space has for its agent (ADR-0298). `AccountProvidersService` picks the adapter of `AccountProviderPort` by the agent of the account, among those `agent-account.module.ts` registers, one for each agent whose **Description** offers accounts (ADR-0334). The accounts of one agent never change what happens to those of another. Accounts and choices stay on this device and are never sent to a server.

## Language

**Agent account**:
A sign-in to one agent kept on this device, known by the email the agent gives.
_Avoid_: profile, Claude account, credentials

**Own account**:
The agent account an agent uses in the user's terminal, one for each agent. It is always listed, and it is neither removed nor signed out from Verdikt.
_Avoid_: default account, main account, terminal account

**Space**:
Personal, or one organisation this device is connected to: where a task is.
_Avoid_: workspace, team

**Account of a space**:
The agent account the sessions of one agent start with in a space, which has one for each agent. A space without one has it chosen before its next start.
_Avoid_: binding, linked account

**Session account choice**:
The account the user kept, or has still to choose, for one session after the account of its space changed.
_Avoid_: override, session account

**Settled session**:
A session whose start checked its account a last time and goes on with it. Before that, a change of account needs no restart: the start takes the new account by itself.
_Avoid_: committed session, locked account

**Start wait**:
The time a session's start is held because its account is signed out or its space has no account yet.
_Avoid_: blocked start, refusal
