import { useCompany } from '../lib/company'
import type { Assignee, Member, Team } from '../lib/types'

/** One select value for "a person or a team": "u:<id>", "t:<id>" or "". */
export const assigneeKey = (a: Partial<Assignee>) => (a.team_id ? `t:${a.team_id}` : a.crew_user_id ? `u:${a.crew_user_id}` : '')
export const parseAssignee = (key: string): Assignee => ({
  team_id: key.startsWith('t:') ? key.slice(2) : null,
  crew_user_id: key.startsWith('u:') ? key.slice(2) : null,
})

export function AssigneeOptions({ members, teams }: { members: Member[]; teams: Team[] }) {
  const { feature } = useCompany()
  const people = members.map((m) => <option key={m.user_id} value={`u:${m.user_id}`}>{m.full_name || 'Unnamed'}</option>)
  if (!teams.length || !feature('teams')) return people
  return (
    <>
      <optgroup label="Teams">{teams.map((t) => <option key={t.id} value={`t:${t.id}`}>{t.name}</option>)}</optgroup>
      <optgroup label="People">{people}</optgroup>
    </>
  )
}
