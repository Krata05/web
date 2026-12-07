// Náhled používá přiřazení a skupiny přihlášeného správce jako vzorek.
// Skutečný přístup jednotlivých členů nadále vyhodnocuje server.
export function projectWorkspace(workspace, role) {
  const { user, tasks, calendarTasks, teams, members } = workspace;
  const admin = role.id === 'admin';
  const allowedTeams = teams.filter(team => team.assigners?.includes(user.id));
  const grants = new Set(allowedTeams.map(team => team.id));
  const scopedTasks = tasks.filter(task => role.taskScope === 'all' ||
    (role.viewDirectTasks && task.directlyAssignedToMe) || (role.viewTeamTasks && task.assignedThroughMyTeam));
  const visibleTaskIds = new Set(scopedTasks.map(task => task.id));
  const related = new Set(scopedTasks.filter(task => task.assignedToMe).flatMap(task => task.teams));
  const visibleTeams = teams.filter(team => role.teamScope === 'all' || (role.teamScope === 'related' &&
    (team.members.includes(user.id) || (role.tasks && related.has(team.id))))).map(team => {
    const { assigners, ...group } = team;
    const canManage = role.teamScope === 'all' || team.members.includes(user.id);
    return { ...group, ...(admin ? { assigners } : {}), canEdit: admin || (canManage && role.editGroups),
      canEditMembers: admin || (canManage && role.directory && role.editGroupMembers),
      canDelete: admin || (canManage && role.deleteGroups) };
  });
  const visibleTeamIds = new Set(visibleTeams.map(team => team.id));
  const visibleTasks = role.tasks ? scopedTasks.map(task => {
    const ownGroupTask = task.created_by === user.id && task.teams.length > 0 && task.teams.every(id => grants.has(id));
    const canEdit = admin || (ownGroupTask && role.editOwnGroupTasks);
    const canDelete = admin || (ownGroupTask && role.deleteOwnGroupTasks);
    return { ...task, canEdit, canDelete, canChangeStatus: Boolean(role.changeStatus &&
      (role.changeVisibleStatus || admin || task.assignedToMe)),
    teams: task.teams.filter(id => visibleTeamIds.has(id) || canEdit),
    checklist: role.checklists ? task.checklist : null,
    commentCount: role.comments ? task.commentCount : 0,
    attachmentCount: role.files ? task.attachmentCount : 0 };
  }) : [];
  const taskCreationTeams = role.tasks && (role.createGroupTasks || role.editOwnGroupTasks) ? allowedTeams : [];
  const visibleMembers = new Set([user.id, ...visibleTeams.flatMap(team => team.members),
    ...taskCreationTeams.flatMap(team => team.members),
    ...visibleTasks.flatMap(task => [task.owner_id, task.created_by, ...task.members])]);
  return {
    ...workspace,
    user: { ...user, isFounder: false, role: admin ? 'admin' : role.id || 'member', access: role },
    tasks: visibleTasks, teams: visibleTeams, taskCreationTeams,
    members: admin ? members : members.filter(member => visibleMembers.has(member.id) || (role.directory && member.active))
      .map(({ id, name, active, email }) => ({ id, name, active, ...(role.directory && role.viewMemberEmails && active ? { email } : {}) })),
    historicalAuthors: workspace.historicalAuthors.filter(member => visibleTasks.some(task => task.created_by === member.id)),
    calendarTasks: role.calendar ? calendarTasks.filter(task => visibleTaskIds.has(task.id))
      .map(task => ({ ...task, due: role.showTaskDeadlines ? task.due : null, scheduled: role.showTaskSchedule ? task.scheduled : null }))
      .filter(task => task.due || task.scheduled) : [],
    budget: role.budget ? workspace.budget : undefined,
    polls: role.polls ? (workspace.polls ?? []).map(poll => ({
      ...poll, canManage: Boolean(role.managePolls || (role.createPolls && poll.ownPoll))
    })) : undefined,
    roles: admin ? workspace.roles : []
  };
}
