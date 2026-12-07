import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../../api'
import { useFetch } from '../../hooks/useFetch'
import type { BudgetLine, Department, Show } from '../../types'
import { formErrors, money, Stat, useDialog } from './shared'
import { NavIcon } from '../../components/NavIcon'
import './finance.css'

/** The department filter value for lines with no department. */
const SHOW_WIDE = 'none'

interface Totals {
  budgeted: number
  spent: number
}

const total = (lines: BudgetLine[]): Totals =>
  lines.reduce((sum, line) => ({ budgeted: sum.budgeted + Number(line.amount), spent: sum.spent + Number(line.spent) }), {
    budgeted: 0,
    spent: 0,
  })

/** How much of a budget is used, as a bar. Over budget turns red. */
function UsedBar({ budgeted, spent }: Totals) {
  const over = spent > budgeted
  const percent = budgeted > 0 ? Math.min(100, (spent / budgeted) * 100) : spent > 0 ? 100 : 0
  const label = budgeted > 0 ? `${Math.round((spent / budgeted) * 100)}% used` : spent > 0 ? 'Not budgeted' : 'Nothing spent'
  return (
    <span className={`fin-budget-bar${over ? ' fin-budget-bar--over' : ''}`} title={label}>
      <span className="fin-budget-bar__fill" style={{ width: `${percent}%` }} />
      <span className="visually-hidden">{label}</span>
    </span>
  )
}

export function BudgetPage() {
  const lines = useFetch<BudgetLine[]>('/finance/budget/')
  const shows = useFetch<Show[]>('/shows/')
  const departments = useFetch<Department[]>('/departments/')
  // ?show= and ?department= keep the filters in the address, so a filtered budget can be linked to.
  const [params, setParams] = useSearchParams()
  const show = params.get('show') ?? ''
  const department = params.get('department') ?? ''
  const [editing, setEditing] = useState<BudgetLine | null | undefined>(undefined)
  const [error, setError] = useState('')

  const setFilter = (name: 'show' | 'department', value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    setParams(next, { replace: true })
  }

  const remove = async (line: BudgetLine) => {
    const paid = line.payment_count
      ? ` Its ${line.payment_count} payment${line.payment_count === 1 ? '' : 's'} stay under Outgoing, off the budget.`
      : ''
    if (!window.confirm(`Delete the “${line.name}” budget line for ${line.show_name}?${paid}`)) return
    setError('')
    try {
      await api(`/finance/budget/${line.id}/`, { method: 'DELETE' })
      lines.reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Couldn’t delete that budget line.')
    }
  }

  if (lines.loading && !lines.data) return <p className="loading">Loading the budget…</p>
  if (!lines.data) return <p className="form__error">Couldn’t load the budget.</p>

  const showList = shows.data ?? []
  const departmentList = departments.data ?? []
  const forShow = lines.data.filter((line) => !show || String(line.show) === show)
  const visible = forShow.filter((line) =>
    !department ? true : department === SHOW_WIDE ? line.department === null : String(line.department) === department,
  )
  const totals = total(visible)
  const remaining = totals.budgeted - totals.spent
  const showName = showList.find((s) => String(s.id) === show)?.name
  const departmentName =
    department === SHOW_WIDE ? 'Show-wide' : departmentList.find((d) => String(d.id) === department)?.name

  // Department subtotals for the chosen show (or every show), show-wide lines first.
  const groups = new Map<string, { key: string; name: string; lines: BudgetLine[] }>()
  for (const line of forShow) {
    const key = line.department === null ? SHOW_WIDE : String(line.department)
    const group = groups.get(key) ?? { key, name: line.department_name ?? 'Show-wide', lines: [] }
    group.lines.push(line)
    groups.set(key, group)
  }
  const byDepartment = [...groups.values()].sort((a, b) =>
    a.key === SHOW_WIDE ? -1 : b.key === SHOW_WIDE ? 1 : a.name.localeCompare(b.name),
  )

  return (
    <section className="finance">
      <div className="page-header">
        <div>
          <h1>
            <NavIcon name="budget" />
            Budget
          </h1>
          <p className="subtitle">
            {showName ? `${showName}’s budget` : 'Every show’s budget'}
            {departmentName ? `: ${departmentName}` : ', by department'}
          </p>
        </div>
        <button type="button" className="button" onClick={() => setEditing(null)}>
          + Add budget line
        </button>
      </div>

      <div className="fin-toolbar">
        <div className="segmented segmented--small" role="group" aria-label="Show">
          <button type="button" aria-pressed={!show} onClick={() => setFilter('show', '')}>
            All shows
          </button>
          {showList.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={show === String(s.id)}
              onClick={() => setFilter('show', String(s.id))}
            >
              {s.name}
            </button>
          ))}
        </div>
        <label className="fin-budget-department">
          <span className="visually-hidden">Department</span>
          <select value={department} onChange={(e) => setFilter('department', e.target.value)}>
            <option value="">All departments</option>
            <option value={SHOW_WIDE}>Show-wide</option>
            {departmentList.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <dl className="fin-stats">
        <Stat label="Budgeted" value={money(totals.budgeted)} />
        <Stat label="Spent" value={money(totals.spent)} />
        <Stat
          label={remaining < 0 ? 'Over budget' : 'Remaining'}
          value={money(Math.abs(remaining))}
          alert={remaining < 0}
        />
        <Stat label="Budget lines" value={visible.length} />
      </dl>

      {error && (
        <p className="form__error" role="alert">
          {error}
        </p>
      )}

      {!department && byDepartment.length > 1 && (
        <section className="fin-section" aria-labelledby="by-department-heading">
          <div className="fin-section__head">
            <h2 id="by-department-heading">By department</h2>
          </div>
          <div className="tile">
            <div className="table-wrap">
              <table className="data-table fin-table">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th className="fin-num">Budgeted</th>
                    <th className="fin-num">Spent</th>
                    <th className="fin-num">Remaining</th>
                    <th>Used</th>
                  </tr>
                </thead>
                <tbody>
                  {byDepartment.map((group) => {
                    const sums = total(group.lines)
                    const left = sums.budgeted - sums.spent
                    return (
                      <tr key={group.key}>
                        <td data-label="Department">
                          <button
                            type="button"
                            className="text-button fin-person-link"
                            onClick={() => setFilter('department', group.key)}
                          >
                            {group.name}
                          </button>
                        </td>
                        <td data-label="Budgeted" className="fin-num">
                          {money(sums.budgeted)}
                        </td>
                        <td data-label="Spent" className="fin-num">
                          {money(sums.spent)}
                        </td>
                        <td data-label="Remaining" className={`fin-num${left < 0 ? ' fin-overdue' : ''}`}>
                          {money(left)}
                        </td>
                        <td data-label="Used">
                          <UsedBar {...sums} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      <section className="fin-section" aria-labelledby="lines-heading">
        <div className="fin-section__head">
          <h2 id="lines-heading">Budget lines</h2>
        </div>
        <div className="tile">
          {visible.length === 0 ? (
            <p className="muted">
              {lines.data.length === 0
                ? 'No budget yet. Add a line for each thing a show’s departments plan to spend on.'
                : 'No budget lines match.'}
            </p>
          ) : (
            <div className="table-wrap">
              <table className="data-table fin-table">
                <thead>
                  <tr>
                    {!show && <th>Show</th>}
                    <th>Department</th>
                    <th>Line item</th>
                    <th className="fin-num">Budgeted</th>
                    <th className="fin-num">Spent</th>
                    <th className="fin-num">Remaining</th>
                    <th>Used</th>
                    <th>
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((line) => {
                    const left = Number(line.remaining)
                    return (
                      <tr key={line.id}>
                        {!show && <td data-label="Show">{line.show_name}</td>}
                        <td data-label="Department">{line.department_name ?? 'Show-wide'}</td>
                        <td data-label="Line item">
                          <strong>{line.name}</strong>
                          {line.notes && <span className="fin-sub">{line.notes}</span>}
                        </td>
                        <td data-label="Budgeted" className="fin-num">
                          {money(line.amount)}
                        </td>
                        <td data-label="Spent" className="fin-num">
                          {money(line.spent)}
                          {line.payment_count > 0 && (
                            <span className="fin-sub">
                              {line.payment_count} payment{line.payment_count === 1 ? '' : 's'}
                            </span>
                          )}
                        </td>
                        <td data-label="Remaining" className={`fin-num${left < 0 ? ' fin-overdue' : ''}`}>
                          {money(left)}
                        </td>
                        <td data-label="Used">
                          <UsedBar budgeted={Number(line.amount)} spent={Number(line.spent)} />
                        </td>
                        <td className="fin-actions">
                          <span className="row-actions">
                            <button type="button" className="text-button" onClick={() => setEditing(line)}>
                              Edit
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              onClick={() => remove(line)}
                              aria-label={`Delete budget line ${line.name}`}
                            >
                              ×
                            </button>
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={show ? 2 : 3}>Total</th>
                    <td className="fin-num">{money(totals.budgeted)}</td>
                    <td className="fin-num">{money(totals.spent)}</td>
                    <td className={`fin-num${remaining < 0 ? ' fin-overdue' : ''}`}>{money(remaining)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
        <p className="form__hint">
          Spending counts payments assigned to a budget line under <Link to="/finance/outgoing">Outgoing</Link>{' '}
          and <Link to="/finance/invoices">Invoices</Link>.
        </p>
      </section>

      {editing !== undefined && (
        <BudgetLineDialog
          line={editing}
          shows={showList}
          departments={departmentList}
          defaultShow={show ? Number(show) : null}
          defaultDepartment={department && department !== SHOW_WIDE ? Number(department) : null}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined)
            lines.reload()
          }}
        />
      )}
    </section>
  )
}

interface BudgetLineDialogProps {
  line: BudgetLine | null
  shows: Show[]
  departments: Department[]
  /** New lines start on the show and department being looked at. */
  defaultShow: number | null
  defaultDepartment: number | null
  onSaved: () => void
  onClose: () => void
}

function BudgetLineDialog({ line, shows, departments, defaultShow, defaultDepartment, onSaved, onClose }: BudgetLineDialogProps) {
  const dialogRef = useDialog()
  const [form, setForm] = useState({
    show: String(line?.show ?? defaultShow ?? shows[0]?.id ?? ''),
    department: String(line ? (line.department ?? '') : (defaultDepartment ?? '')),
    name: line?.name ?? '',
    amount: line?.amount ?? '',
    notes: line?.notes ?? '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const set = (name: keyof typeof form, value: string) => setForm({ ...form, [name]: value })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setErrors({})
    const body = {
      ...form,
      show: form.show ? Number(form.show) : null,
      department: form.department ? Number(form.department) : null,
    }
    try {
      await api(line ? `/finance/budget/${line.id}/` : '/finance/budget/', {
        method: line ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      })
      onSaved()
    } catch (err) {
      setErrors(formErrors(err))
      setSaving(false)
    }
  }

  const error = (name: string) => errors[name] && <small className="form__field-error">{errors[name]}</small>

  return (
    <dialog ref={dialogRef} className="dialog" onClose={onClose} aria-labelledby="budget-line-title">
      <form className="form" onSubmit={submit} noValidate>
        <div className="dialog__header">
          <h2 id="budget-line-title">{line ? 'Edit budget line' : 'Add a budget line'}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {errors.form && <p className="form__error">{errors.form}</p>}
        {shows.length === 0 && <p className="form__error">Add a show first: every budget belongs to a show.</p>}
        <div className="form__grid">
          <label className="form__field">
            <span>
              Show<span aria-hidden="true"> *</span>
            </span>
            <select value={form.show} onChange={(e) => set('show', e.target.value)} required>
              {shows.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {error('show')}
          </label>
          <label className="form__field">
            <span>Department</span>
            <select value={form.department} onChange={(e) => set('department', e.target.value)}>
              <option value="">Show-wide (no department)</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            {error('department')}
          </label>
          <label className="form__field">
            <span>
              Line item<span aria-hidden="true"> *</span>
            </span>
            <input
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="e.g. Camera rentals"
              autoComplete="off"
              required
            />
            {error('name')}
          </label>
          <label className="form__field">
            <span>
              Budgeted<span aria-hidden="true"> *</span>
            </span>
            <input
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => set('amount', e.target.value.replace(/[^0-9.]/g, ''))}
              placeholder="0.00"
              required
            />
            {error('amount')}
          </label>
          <label className="form__field form__span">
            <span>Notes</span>
            <textarea rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </label>
        </div>
        <div className="inline-form__actions">
          <button type="submit" className="button" disabled={saving || shows.length === 0}>
            {saving ? 'Saving…' : line ? 'Save changes' : 'Add budget line'}
          </button>
          <button type="button" className="button button--secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  )
}
