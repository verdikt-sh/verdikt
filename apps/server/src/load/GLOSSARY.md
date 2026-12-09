# Server load

The load of each member's devices, as the organisation's server keeps it: the hours each device sends once its member shares them (ADR-0171), one way, never sent back to a device. `StoreLoadHoursCommand` carries a batch, and `MemberLoadHourRepository` keeps it.

## Language

**Member load hour**:
One ended hour of the load of one task, repo or Verdikt itself, on one device of a member, as the organisation's server keeps it: the device's **Roll-up** of that hour, with the repo, versions, machine, commits, skills and flows its annotations name for it. A device has one roll-up per hour and group; the server has one member load hour per device, hour and group.
_Avoid_: metric, sample, telemetry, roll-up
