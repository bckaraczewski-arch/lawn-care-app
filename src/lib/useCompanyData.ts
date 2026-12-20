import { useEffect, useState } from 'react'
import { useAuth } from './auth'
import { supabase } from './supabase'
import type { Member, Service } from './types'

/** Services and team members, used by most job forms. */
export function useCompanyLookups() {
  const { active } = useAuth()
  const [services, setServices] = useState<Service[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const companyId = active?.company_id

  useEffect(() => {
    if (!companyId) return
    let live = true
    Promise.all([
      supabase.from('services').select('*').eq('company_id', companyId).eq('active', true).order('name'),
      supabase.from('memberships').select('user_id, full_name, role').eq('company_id', companyId).neq('role', 'client').order('full_name'),
    ]).then(([s, m]) => {
      if (!live) return
      setServices((s.data as Service[]) ?? [])
      setMembers((m.data as Member[]) ?? [])
    })
    return () => {
      live = false
    }
  }, [companyId])

  const memberName = (id: string | null) =>
    id ? (members.find((m) => m.user_id === id)?.full_name || 'Unnamed') : 'Unassigned'

  return { services, members, memberName }
}
