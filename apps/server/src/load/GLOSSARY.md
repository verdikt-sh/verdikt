# Server load

The load of each member's devices, as the organisation's server keeps it: the hours each device sends once its member shares them (ADR-0171), one way, never sent back to a device. `StoreLoadHoursCommand` carries a batch, and `MemberLoadHourRepository` keeps it.

## Language

**Member load hour**:
One ended hour of the load of one task, repo or Verdikt itself, on one device of a member, as the organisation's server keeps it.
_Avoid_: metric, sample, telemetry
