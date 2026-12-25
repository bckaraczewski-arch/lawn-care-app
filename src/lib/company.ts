import { useMemo } from 'react'
import { useAuth } from './auth'
import { defaultPerm, featureOn, permissionFeatureOn, type Permission } from './permissions'
import { ROLE_LABEL } from './roles'
import { MENU, type CompanyRole, type CompanySettings, type Feature, type MenuKey } from './settings'
import { supabase, type Role } from './supabase'
import { FREQUENCY_LABEL, STATUS_LABEL, type JobStatus, type Plan } from './types'

const NONE: CompanySettings = {}
const NO_ROLES: CompanyRole[] = []

/** The signed-in person's company: its settings, its wording, and what this person may do. */
export function useCompany() {
  const { active, refresh } = useAuth()
  return useMemo(() => {
    const settings = active?.companies?.settings ?? NONE
    const roles = active?.companies?.company_roles ?? NO_ROLES
    const role: Role = active?.role ?? 'crew'
    const roleRow = (r: Role, customId?: string | null) =>
      (customId && roles.find((x) => x.id === customId)) || roles.find((x) => x.builtin && x.base === r)
    const mine = roleRow(role, active?.custom_role_id)
    const feature = (f: Feature) => featureOn(settings, f)
    const can = (p: Permission) =>
      permissionFeatureOn(settings, p) && (role === 'owner' ? !p.startsWith('portal_') : mine?.permissions[p] ?? defaultPerm(role, p))

    return {
      companyId: active?.company_id ?? '',
      name: active?.companies?.name ?? '',
      role,
      isOwner: role === 'owner',
      settings,
      roles,
      can,
      feature,
      showMoney: can('see_prices'),
      /** The two halves of the office inbox. */
      readsRequests: can('handle_requests'),
      readsMessages: can('message_clients') && feature('messages'),
      roleLabel: (r: Role, customId?: string | null) => roleRow(r, customId)?.name ?? ROLE_LABEL[r],
      menuLabel: (k: MenuKey) => settings.menu?.[k] || MENU.find((m) => m.key === k)!.name,
      statusLabel: (s: JobStatus) => settings.statuses?.[s] || STATUS_LABEL[s],
      repeatLabel: (p: Pick<Plan, 'frequency' | 'interval_days'>) =>
        p.frequency !== 'custom' ? FREQUENCY_LABEL[p.frequency]
          : settings.repeats?.find((r) => r.days === p.interval_days)?.name ?? `Every ${p.interval_days} days`,
      weekStart: settings.week_start ?? 1,
      /** Saves some settings and applies them right away. Returns an error message, or null. */
      save: async (patch: CompanySettings) => {
        const { error } = await supabase.rpc('update_company_settings', { cid: active!.company_id, patch })
        if (!error) await refresh()
        return error?.message ?? null
      },
    }
    // refresh is recreated every render but always does the same thing.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [active])
}
