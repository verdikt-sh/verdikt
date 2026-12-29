import { createAccessControl } from "better-auth/plugins/access";

import { MEMBER_ACTIONS, ROLE_ACTIONS } from "~/auth/role-permissions";

export const accessControl = createAccessControl({ member: MEMBER_ACTIONS });

export const authRoles = {
  owner: accessControl.newRole({ member: [...ROLE_ACTIONS.owner] }),
  admin: accessControl.newRole({ member: [...ROLE_ACTIONS.admin] }),
  member: accessControl.newRole({ member: [...ROLE_ACTIONS.member] }),
};
