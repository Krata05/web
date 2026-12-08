const dependencies = {
  showTaskDeadlines: ['calendar'], showTaskSchedule: ['calendar'], calendarExport: ['calendar'],
  viewMemberEmails: ['directory'], changeStatus: ['tasks'], changeVisibleStatus: ['changeStatus'],
  createGroupTasks: ['tasks'], editOwnGroupTasks: ['tasks'], deleteOwnGroupTasks: ['tasks'],
  editTaskPriority: ['tasks'], editTaskDates: ['tasks'], setTaskOwner: ['tasks'], reassignGroupTasks: ['editOwnGroupTasks'],
  checklists: ['tasks'], completeChecklist: ['checklists'], addChecklist: ['checklists'],
  editChecklist: ['checklists'], deleteChecklist: ['checklists'], comments: ['tasks'], postComments: ['comments'],
  files: ['tasks'], fileOverview: ['files'], downloadFiles: ['files'], uploadFiles: ['files'],
  removeOwnFiles: ['files'], removeOtherFiles: ['files'],
  downloadGroupFiles: ['groupFiles'], uploadGroupFiles: ['groupFiles'],
  removeOwnGroupFiles: ['groupFiles'], removeOtherGroupFiles: ['groupFiles'],
  createBudget: ['budget'], editBudget: ['budget'], deleteBudget: ['budget'], setBudgetLimit: ['budget'],
  createPolls: ['polls'], managePolls: ['polls'],
  editGroupMembers: ['directory']
};
const groupRights = ['createGroups', 'editGroups', 'editGroupMembers', 'deleteGroups', 'groupFiles'];

export function validRolePermissions(role) {
  const result = { ...role };
  const enabled = key => Boolean(result[key]) && (dependencies[key] || []).every(enabled);
  if (result.teamScope === 'none') for (const key of groupRights) result[key] = 0;
  for (const key of Object.keys(dependencies)) if (!enabled(key)) result[key] = 0;
  return result;
}

export function toggleRolePermissions(role, keys, on) {
  const result = { ...role };
  function enable(key) {
    result[key] = 1;
    for (const parent of dependencies[key] || []) enable(parent);
    if (groupRights.includes(key) && result.teamScope === 'none') result.teamScope = 'related';
  }
  for (const key of keys) {
    if (on) enable(key);
    else result[key] = 0;
  }
  return validRolePermissions(result);
}
