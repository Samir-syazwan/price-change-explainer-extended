export interface SessionUser {
  id: number
  username: string
  display_name: string
  role: 'supplier' | 'item_manager' | 'procurement' | 'admin'
  vendor_id: string | null
  vendor_name: string | null
}

export const ROLE_LABEL: Record<SessionUser['role'], string> = {
  supplier: 'Supplier', item_manager: 'Item manager', procurement: 'Procurement', admin: 'Administrator',
}

/** Each role's start page. */
export const HOME: Record<SessionUser['role'], string> = {
  supplier: '/supplier', item_manager: '/review', procurement: '/procurement', admin: '/admin',
}

export function useSession() {
  const user = useState<SessionUser | null>('user', () => null)
  const loaded = useState('user-loaded', () => false)
  async function refresh() {
    try {
      user.value = (await api<{ user: SessionUser | null }>('/api/auth/me')).user
    }
    catch {
      user.value = null
    }
    loaded.value = true
  }
  async function logout() {
    await $fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    user.value = null
    await navigateTo('/login')
  }
  return { user, loaded, refresh, logout }
}
