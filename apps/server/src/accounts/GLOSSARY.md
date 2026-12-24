# Accounts

Who may use the organisation's server, and how a person gets in: the members, their roles and devices, and the single-use links that let someone set a password. `AccountsService` issues, inspects and accepts links; `MembersService` lists, removes, resets and renames members, and gives the member directory; a member renames only themself, and a rename publishes `MemberRenamedEvent` (ADR-0134); `DevicesService` lists and signs out a member's devices; `FirstAdminService` issues the first admin's link.

## Language

**Organization**:
The team that runs this server, with one owner.
_Avoid_: tenant, workspace, company

**Organisation plugin repository**:
The GitHub repository, as `owner/name`, that the organisation sets for its skills and flows, which every member's app clones (ADR-0162).
_Avoid_: org repo, skills repo, marketplace

**Member**:
A person with an account in the organization, signed in by email and password, under a name they choose on joining and alone may change.
_Avoid_: user, account holder, seat

**Member directory**:
The id and name of every member of the organization, which any member may read, unlike the list of members with their emails and roles that only the owner and admins see.
_Avoid_: roster, colleague list, public profile

**Role**:
What a member may do: the owner and admins manage members, a member does not.
_Avoid_: permission level, rank

**Device**:
One session of a member, named by the app that opened it.
_Avoid_: login, client, machine

**Link**:
A single-use URL the server issues to invite someone, to reset a member's password or for the first admin, which is valid, used or expired; a member has one valid reset link at most, since a new one revokes the older ones, and a revoked link reads as expired.
_Avoid_: access link, magic link, token URL

**First admin**:
The link a server with no owner offers once, which makes whoever accepts it the owner.
_Avoid_: bootstrap admin, setup link
