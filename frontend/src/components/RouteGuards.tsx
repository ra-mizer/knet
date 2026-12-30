import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { canAccess, isTalent, type Role } from '../auth/roles'
import { isInSection } from '../navigation'
import { ForbiddenPage } from '../pages/ForbiddenPage'

/** The only pages talent logins open; anything else sends them to their portal. */
const TALENT_PAGES = ['/talent', '/account', '/contact']

/** Sends signed-out visitors to the login page, remembering where they were headed. */
export function RequireAuth() {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <p className="loading">Loading…</p>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (isTalent(user) && !TALENT_PAGES.some((page) => isInSection(location.pathname, page))) {
    return <Navigate to="/talent" replace />
  }
  return <Outlet />
}

/**
 * Hides pages from roles that can't use them. This is for the UI only; the
 * API enforces the same rules on the server.
 */
export function RequireRole({
  roles,
  departments,
  departmentPage,
  children,
}: {
  roles?: Role[]
  /** Also lets in anyone in these departments, whatever their role. */
  departments?: string[]
  /** Instead follows this department page's rules (e.g. Finance). */
  departmentPage?: string
  children?: ReactNode
}) {
  const { user } = useAuth()
  if (!canAccess(user, { roles, departments, departmentPage })) return <ForbiddenPage />
  return children ?? <Outlet />
}
