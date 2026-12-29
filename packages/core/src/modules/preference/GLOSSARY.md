# Preference

A preference is a value the app keeps for the whole app on this device, such as the mode and the two themes, the first launch, the choices New task keeps (the last repo, the model, the permission mode and the fast mode), the default effort set in Settings, the changes to the **Notification events** of this device and the notification sound, which the notification module reads, whether the computer is **Kept awake**, how a problem report is written, posted and what it attaches, the **Shortcut changes**, the Open in list, which the `open-in` module writes through this one, the local identity, which this module mints on first need, or the organisation's identity the sync module sets while attached; tasks and comments are written under the **Write identity** these two give. The host keeps it; the page may remember a passed first launch to skip a read. `PreferenceService` reads one, or its default when the user never changed it, and writes one; `GetPreferencesQuery`, `SetPreferenceCommand` and `PickThemeCommand`, which writes a theme and the mode that shows it at once, serve the page, and `PreferenceChangedEvent` announces each write. Each preference is one row of a table only the host has (ADR-0025).

## Language

**Preference**:
A value the app keeps for the whole app on this device, a choice of the user or a step they passed, with a default until it changes.
_Avoid_: option, user setting

**Mode**:
The preference that picks which of the two chosen themes the app wears: System, which follows the operating system, Light or Dark; it is stored under the name `theme`.
_Avoid_: color scheme, appearance

**Theme**:
A named set of the app's colours, made for one mode, light or dark, such as Nord or Paper.
_Avoid_: palette, skin

**Light theme**:
The preference that names the **Theme** the app wears in light, Light until the user picks another.
_Avoid_: day theme

**Dark theme**:
The preference that names the **Theme** the app wears in dark, Dark until the user picks another.
_Avoid_: night theme

**Shortcut changes**:
The preference that holds, for each platform, the chords the user gave a shortcut in place of its defaults, or none for one they cleared. The **Keymap** is worked out from it.
_Avoid_: key bindings, custom shortcuts

**Keymap**:
The chords of every shortcut as they stand now: the defaults, with the **Shortcut changes** applied.
_Avoid_: hotkeys, key mapping

**First launch**:
The preference that records whether the user has passed the First launch screen on this device.
_Avoid_: onboarding, setup wizard

**Local identity**:
The organisation and the owner this device minted once for itself, which it writes its tasks and comments under while solo; it is never overwritten.
_Avoid_: account, user id, tenant

**Write identity**:
The organisation and the owner a new task or comment is written under: the organisation's ids while the sync module set them, the **Local identity** otherwise.
_Avoid_: current user, active account, author

**Last repo**:
The preference that names the repo New task proposes, the one the user last chose or added.
_Avoid_: default repo, current repo

**Model**:
The preference that picks the model a new task's agent runs with, kept as the id that agent takes, such as `opus` or `claude-opus-5-5`.
_Avoid_: engine, LLM

**Chosen agent**:
The preference that names the agent New task and New session propose, none standing for the **Default agent**.
_Avoid_: current agent

**Default agent**:
The preference that names the agent chosen as the [Default agent](../agent-provider/GLOSSARY.md), used while it is installed; none leaves the choice to the order of the catalogue (ADR-0333).
_Avoid_: default engine, main agent

**Agent choices**:
The preference that holds the model, the effort, the permission mode and the fast mode kept for each agent other than Claude Code, whose own stay in the preferences of these names.
_Avoid_: agent profile, agent settings

**Effort**:
The preference that picks how long the agent of a new session reasons unless its start picks another level: Low, Medium, High, Extra high or Max, and Ultra or Persistent for the models that have them.
_Avoid_: thinking level, reasoning budget

**Permission mode**:
The preference that picks what the agent of a new task may do without asking: the agent's own settings, Ask, Accept edits, Auto or Full access.
_Avoid_: permissions preset, approval mode

**Fast mode**:
The preference that asks the agent to answer faster, on the models that support it, for every session started after it changes.
_Avoid_: turbo, speed mode
