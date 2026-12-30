# Flow secret

The values the scripts of flows and tools read as environment variables, kept on this device only, and masked wherever a script's text leaves it. `FlowSecretService` sets, lists and forgets them on the secret shelf, which `SecretShelfDomainService` checks and `SecretShelfKeepService` keeps under one keychain entry through `SecretStoreService`, or, on a Linux without a keyring and once the user agreed, in `secrets.env` through `SecretFilePort`. Through `SecretLookupService`, it looks a step secret up on this device, then in the shell environment, and hands only the ones a script step names to that step's script. For a tool, it looks a key up on this device, then in the env file `EnvFilePort` reads at each launch, never in the shell environment (ADR-0288). `SecretMaskService` builds, with `SecretMaskDomainService`, the masked forms of every secret it knows, and the script log, the step outputs and the conversation upload pass their text through it. `FlowRunInputsService` keeps the run secret inputs of each flow run under one keychain entry, or in `flow-run-inputs.json` on a Linux without a keyring, and adds them to the masks while their run exists; `KeptInputsService` keeps the **Kept secret inputs** in the same place.

Each [Space](../agent-account/GLOSSARY.md) keeps its own flow secrets, and nothing crosses from one to another: two organisations working on the same repo each keep their own value under the same name (ADR-0337). Beside them, the **Common secrets** are kept once for every space, and a space's own secret of the same name wins over a common one (ADR-0340). `TaskOrganisationService` hands in, through `FlowSecretService.spacesWith`, the space of each task and the space shown, which `ServerService.shownOrganisation` names. A step or a tool call reads the space of its task and the common secrets; what has no task yet, such as a flow about to start, reads the space shown. A person's `verdikt secret list` reads every space and the common secrets, each secret marked with its own; an agent's reads its task's space and the common secrets that space keeps none of (ADR-0340).

## Language

**Flow secret**:
A named value, such as a token, a script of a flow or a tool reads from its environment, kept on this device; once saved, only its name and a short preview are shown again.
_Avoid_: credential, flow variable, env var

**Step secret**:
A flow secret a script step names as one its script reads, the only kind its script receives.
_Avoid_: required secret, secret dependency

**Secret shelf**:
Every flow secret this device keeps, in every space and for every space, with its retired values and, when it replaced one that could not be read, the instant it started (ADR-0245).
_Avoid_: vault, secret list

**Common secret**:
A flow secret kept once for every space, Personal included, rather than for one.
_Avoid_: global secret, shared secret, default secret

**Retired value**:
A value a flow secret had before it was replaced or deleted, kept only to be masked, up to fifty of them.
_Avoid_: old secret, history

**Secrets file**:
The plain-text file that keeps the flow secrets of a device with no keychain, once the user agreed.
_Avoid_: dotenv, fallback store

**Shell secret**:
A step secret this device does not keep, read at each launch from the shell environment, which agents see too.
_Avoid_: environment secret, inherited secret

**Env file**:
The `.env` at the root of a project's main checkout, read at each launch of a tool and never copied.
_Avoid_: dotenv file, environment file

**Env-file secret**:
A value a tool names that this device does not keep, or keeps for others only, read from the **Env file**.
_Avoid_: project secret, repo secret

**Limited secret**:
A flow secret kept for some flows or tools only, by their names alone, which no flow or tool of another name receives; one of the same name in another repo, or a personal one, does. It also hides from those others a **Common secret** of its name rather than letting them fall back to it.
_Avoid_: scoped secret, restricted secret

**Mask**:
To hide a flow secret behind its name in text that leaves a script.
_Avoid_: redact, scrub, censor

**Missing secret**:
A step secret found neither on this device nor in the shell environment, or a value a tool names found neither on this device nor in the **Env file**.
_Avoid_: unset secret, absent secret

**Run secret input**:
The value given at a flow's start for an input the flow declares `secret: true`, kept apart from its run, and only as long as that run.
_Avoid_: secret argument, hidden input

**Kept secret input**:
The value of a `secret: true` input kept for a holder that starts the flow again later, such as an automation, under the holder's id beside the **Run secret inputs**, until the holder forgets it.
_Avoid_: saved answer, stored input

**Unreadable secrets**:
The flow secrets of a device whose **Secret shelf** cannot be read now, or is a **Lost shelf**.
_Avoid_: locked secrets

**Lost shelf**:
A secret shelf asking again would not read: the keychain works but does not decrypt it, its text does not parse, or its secrets file cannot be read (ADR-0245).
_Avoid_: corrupted shelf, broken shelf
