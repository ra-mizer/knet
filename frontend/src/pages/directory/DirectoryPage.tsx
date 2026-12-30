import { useMemo, useState } from 'react'
import { api } from '../../api'
import { canManageUser, isManagerLevel, isSiteManager, ROLE_LABELS, type Role, type User } from '../../auth/roles'
import { useAuth } from '../../auth/useAuth'
import { NewAccountNotice } from '../../components/NewAccountNotice'
import { RequestRemovalDialog } from '../../components/RequestRemovalDialog'
import { useFetch } from '../../hooks/useFetch'
import type { Department } from '../../types'
import { StaffFormDialog } from './StaffFormDialog'
import { StaffTile } from './StaffTile'
import { NavIcon } from '../../components/NavIcon'
import './directory.css'

const UNASSIGNED = 'Unassigned'

export function DirectoryPage() {
  const { user } = useAuth()
  // The roster, or (Directors, Assistants and Site Managers) the staff archive.
  const [view, setView] = useState<'roster' | 'archive'>('roster')
  const archive = view === 'archive'
  const people = useFetch<User[]>(archive ? '/users/?archived=1' : '/users/')
  const departments = useFetch<Department[]>('/departments/')
  const [search, setSearch] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState('')
  const [roleFilter, setRoleFilter] = useState<Role | ''>('')
  // undefined = dialog closed, null = adding someone new, User = editing.
  const [editing, setEditing] = useState<User | null | undefined>(undefined)
  const [created, setCreated] = useState<User | null>(null)
  const [requesting, setRequesting] = useState<User | null>(null)
  const [notice, setNotice] = useState('')

  const manager = isManagerLevel(user)
  const assignableRoles = user?.assignable_roles ?? []

  const groups = useMemo(() => {
    const query = search.trim().toLowerCase()
    const matches = (people.data ?? []).filter((person) => {
      if (departmentFilter && String(person.department ?? '') !== departmentFilter) return false
      if (roleFilter && person.role !== roleFilter) return false
      if (!query) return true
      return [person.first_name, person.last_name, person.title, person.email, person.phone, person.lodging, person.room_number]
        .join(' ')
        .toLowerCase()
        .includes(query)
    })
    const byDepartment = new Map<string, User[]>()
    for (const person of matches) {
      const name = person.department_name ?? UNASSIGNED
      byDepartment.set(name, [...(byDepartment.get(name) ?? []), person])
    }
    // Alphabetical, with people who have no department last.
    return [...byDepartment.entries()].sort(([a], [b]) =>
      a === UNASSIGNED ? 1 : b === UNASSIGNED ? -1 : a.localeCompare(b),
    )
  }, [people.data, search, departmentFilter, roleFilter])

  const handleSaved = (saved: User) => {
    setEditing(undefined)
    if (saved.temporary_password) setCreated(saved)
    people.reload()
    departments.reload()
  }

  const handleRemove = async (person: User) => {
    const name = `${person.first_name} ${person.last_name}`
    if (
      !window.confirm(
        `Delete ${name}'s account? They won't be able to log in. Their records are kept, and the account can be restored from Dev Login.`,
      )
    )
      return
    await api(`/users/${person.id}/`, { method: 'DELETE' })
    people.reload()
  }

  const handleArchive = async (person: User) => {
    const name = `${person.first_name} ${person.last_name}`.trim()
    if (!window.confirm(`Move ${name} off the roster and into the staff archive? You can restore them any time.`)) return
    await api(`/users/${person.id}/archive/`, { method: 'POST' })
    setNotice(`${name} was moved to the staff archive.`)
    people.reload()
  }

  const handleRestore = async (person: User) => {
    const name = `${person.first_name} ${person.last_name}`.trim()
    await api(`/users/${person.id}/restore/`, { method: 'POST' })
    setNotice(`${name} is back on the roster.`)
    people.reload()
  }

  const total = people.data?.length ?? 0
  const shown = groups.reduce((count, [, members]) => count + members.length, 0)
  const filtered = search || departmentFilter || roleFilter

  return (
    <section className="directory">
      <div className="page-header">
        <div>
          <h1>
            <NavIcon name="contacts" />
            Directory
          </h1>
          <p className="subtitle">{archive ? 'Staff archive: people no longer on the roster' : 'All staff and crew'}</p>
        </div>
        {manager && assignableRoles.length > 0 && !archive && (
          <button type="button" className="button" onClick={() => setEditing(null)}>
            + Add staff member
          </button>
        )}
      </div>

      {created && <NewAccountNotice person={created} onDismiss={() => setCreated(null)} />}
      {notice && (
        <p className="notice notice--success" role="status">
          {notice}
        </p>
      )}

      {manager && (
        <div className="segmented directory__view" role="group" aria-label="Show">
          {(
            [
              ['roster', 'Roster'],
              ['archive', 'Archive'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => {
                setView(value)
                setNotice('')
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="filters" role="search">
        <label className="form__field filters__search">
          <span>Search</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, title, email, phone or lodging"
          />
        </label>
        <label className="form__field">
          <span>Department</span>
          <select value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)}>
            <option value="">All departments</option>
            {(departments.data ?? []).map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </select>
        </label>
        <label className="form__field">
          <span>Role</span>
          <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as Role | '')}>
            <option value="">All roles</option>
            {(Object.keys(ROLE_LABELS) as Role[]).filter((role) => role !== 'talent').map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {people.loading && !people.data && <p className="loading">{archive ? 'Loading the archive…' : 'Loading directory…'}</p>}
      {people.error && !people.data && <p className="form__error">Couldn’t load the directory.</p>}

      {people.data && (
        <p className="muted directory__count" aria-live="polite">
          {filtered ? `Showing ${shown} of ${total} people` : `${total} people`}
        </p>
      )}

      {people.data && groups.length === 0 && (
        <div className="tile">
          <p className="muted">
            {filtered
              ? 'No one matches those filters.'
              : archive
                ? 'No one is in the archive. Archive someone from the roster to move them here.'
                : 'No one has been added yet.'}
          </p>
        </div>
      )}

      {groups.map(([department, members]) => (
        <section key={department} className="directory__group" aria-label={department}>
          <h2>
            {department} <span className="directory__group-count">({members.length})</span>
          </h2>
          <ul className="staff-tiles">
            {members.map((person) => {
              const manageable = canManageUser(user, person)
              return (
                <StaffTile
                  key={person.id}
                  person={person}
                  onEdit={manageable ? () => setEditing(person) : undefined}
                  onArchive={manageable && !archive ? () => handleArchive(person) : undefined}
                  onRestore={manageable && archive ? () => handleRestore(person) : undefined}
                  onRemove={manageable && isSiteManager(user) ? () => handleRemove(person) : undefined}
                  onRequestRemoval={manageable && !isSiteManager(user) ? () => setRequesting(person) : undefined}
                />
              )
            })}
          </ul>
        </section>
      ))}

      {requesting && (
        <RequestRemovalDialog
          person={{ id: requesting.id, name: `${requesting.first_name} ${requesting.last_name}` }}
          onClose={() => setRequesting(null)}
          onSent={(message) => {
            setRequesting(null)
            setNotice(message)
          }}
        />
      )}

      {editing !== undefined && (
        <StaffFormDialog
          person={editing}
          departments={departments.data ?? []}
          assignableRoles={assignableRoles}
          onSaved={handleSaved}
          onClose={() => setEditing(undefined)}
        />
      )}
    </section>
  )
}
