# Server load

The load of each member's devices, as the organisation's server keeps it: the hours each device sends once its member shares them (ADR-0171), one way, never sent back to a device. `StoreLoadHoursCommand` carries a batch, and `MemberLoadHourRepository` keeps it. `ShareLoadCommand` carries a device's **Load sharing** (ADR-0195), and `LoadService` gives the other modules what the load was, a repo's as the sum of its tasks' hour by hour (ADR-0339), and who shares it.

## Language

**Member load hour**:
One ended hour of the load of one task or of Verdikt itself, on one device of a member, as the organisation's server keeps it: the device's **Roll-up** of that hour, with the repo, versions, machine, commits, skills and flows its annotations name for it. The server has one per device, hour and group, and none for a repo, whose load it adds up from its tasks' member load hours (ADR-0339).
_Avoid_: metric, sample, telemetry, roll-up

**Load sharing**:
Whether a device of a member sends its load to the organisation: the yes or the no it last told the server. A member shares once one of their connected devices does, does not share once one said no and none yes, and is not known yet while none answered.
_Avoid_: consent, opt-in
