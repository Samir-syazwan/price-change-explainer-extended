// Page guard: sends people who are not signed in to the sign-in page, and people to their own role's pages.
// This is only for convenience; the server checks every request again.
const ALLOWED: Record<string, SessionUser['role'][]> = {
  '/supplier': ['supplier'],
  '/review': ['item_manager'],
  '/exports': ['item_manager'],
  '/procurement': ['procurement', 'item_manager'],
  '/admin': ['admin'],
  '/imports': ['admin', 'item_manager'],
}

export default defineNuxtRouteMiddleware(async (to) => {
  const { user, loaded, refresh } = useSession()
  if (!loaded.value) await refresh()
  if (to.path === '/setup') return
  if (!user.value) return to.path === '/login' ? undefined : navigateTo(`/login?next=${encodeURIComponent(to.fullPath)}`)
  if (to.path === '/login' || to.path === '/') return navigateTo(HOME[user.value.role])
  const rule = Object.entries(ALLOWED).find(([p]) => to.path === p || to.path.startsWith(`${p}/`))
  if (rule && !rule[1].includes(user.value.role)) return navigateTo(HOME[user.value.role])
})
