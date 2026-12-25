import { useEffect, useState } from 'react'
import { useAuth } from './auth'
import { supabase } from './supabase'
import type { Assignee, Member, Service, Team } from './types'

/** Services, people and teams, used by most job forms. */
export function useCompanyLookups() {
  const { active } = useAuth()
  const [services, setServices] = useState<Service[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const companyId = active?.company_id

  useEffect(() => {
    if (!companyId) return
    let live = true
    Promise.all([
      // Hidden services are included so old jobs keep their name; forms filter on `active`.
      supabase.from('services').select('*').eq('company_id', companyId).order('sort_order').order('name'),
      supabase.from('memberships').select('user_id, full_name, role, custom_role_id').eq('company_id', companyId).neq('role', 'client').order('full_name'),
      supabase.from('teams').select('id, name, color, team_members(user_id)').eq('company_id', companyId).order('name'),
    ]).then(([s, m, t]) => {
      if (!live) return
      setServices((s.data as Service[]) ?? [])
      setMembers((m.data as Member[]) ?? [])
      setTeams((t.data as Team[]) ?? [])
    })
    return () => {
      live = false
    }
  }, [companyId])

  const memberName = (id: string | null) =>
    id ? (members.find((m) => m.user_id === id)?.full_name || 'Unnamed') : 'Unassigned'
  const assigneeName = (a: Assignee) =>
    a.team_id ? (teams.find((t) => t.id === a.team_id)?.name ?? 'Team') : memberName(a.crew_user_id)

  return { services, members, teams, memberName, assigneeName }
}
