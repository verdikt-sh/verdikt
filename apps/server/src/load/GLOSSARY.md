# Server load

The load of each member's devices, as the organisation's server keeps it: the hours each device sends once its member shares them (ADR-0171), one way, never sent back to a device. `StoreLoadHoursCommand` carries a batch, and `MemberLoadHourRepository` keeps it. `ShareLoadCommand` carries a device's **Load sharing** (ADR-0195), and `LoadService` gives the other modules what the load was and who shares it.

## Language

**Member load hour**:
One ended hour of the load of one task, repo or Verdikt itself, on one device of a member, as the organisation's server keeps it: the device's **Roll-up** of that hour, with the repo, versions, machine, commits, skills and flows its annotations name for it. A device has one roll-up per hour and group; the server has one member load hour per device, hour and group.
_Avoid_: metric, sample, telemetry, roll-up

**Load sharing**:
Whether a device of a member sends its load to the organisation: the yes or the no it last told the server. A member shares once one of their connected devices does, does not share once one said no and none yes, and is not known yet while none answered.
_Avoid_: consent, opt-in
