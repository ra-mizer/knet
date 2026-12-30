import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../../api'
import { NavIcon } from '../../components/NavIcon'
import { TalentName } from '../../components/TalentPhoto'
import { useFetch } from '../../hooks/useFetch'
import '../finance/finance.css'
import type { TalentStatsRow } from './types'
import './talent.css'

const FIELDS = [
  ['rank', 'Ranking'],
  ['votes', 'Votes'],
  ['challenge_wins', 'Challenges won'],
] as const
type Field = (typeof FIELDS)[number][0]

/** Directors, Assistants and Site Managers: the ranking and stats each person sees on their home page. */
export function TalentStatsPage() {
  const stats = useFetch<TalentStatsRow[]>('/talent/stats/')
  const [show, setShow] = useState('')
  // What's been typed and not saved yet, by person.
  const [edits, setEdits] = useState<Record<number, Partial<Record<Field, string>>>>({})
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  if (!stats.data) {
    return stats.error ? <p className="form__error">Couldn’t load the stats.</p> : <p className="loading">Loading…</p>
  }
  const all = stats.data
  const shows = [...new Map(all.map((row) => [String(row.show), row.show_name]))]
  const rows = all
    .filter((row) => !show || String(row.show) === show)
    .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.name.localeCompare(b.name) || 0)
  const changed = all.filter((row) => edits[row.influencer])
  const valueOf = (row: TalentStatsRow, field: Field) => edits[row.influencer]?.[field] ?? String(row[field] ?? '')

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const wrong = changed.find((row) =>
      FIELDS.some(([field]) => !(field === 'rank' ? /^([1-9]\d{0,3})?$/ : /^\d{0,9}$/).test(valueOf(row, field).trim())),
    )
    if (wrong) {
      setMessage({ ok: false, text: `Use whole numbers for ${wrong.name} (rankings start at 1), or leave them blank.` })
      return
    }
    setSaving(true)
    setMessage(null)
    try {
      await api('/talent/stats/', {
        method: 'PUT',
        body: JSON.stringify(
          changed.map((row) => ({
            influencer: row.influencer,
            ...Object.fromEntries(
              FIELDS.map(([field]) => {
                const text = valueOf(row, field).trim()
                return [field, text === '' ? null : Number(text)]
              }),
            ),
          })),
        ),
      })
      setEdits({})
      setMessage({ ok: true, text: 'Saved. Talent see it on their home page now.' })
      stats.reload()
    } catch (error) {
      setMessage({ ok: false, text: error instanceof ApiError ? error.message : 'Couldn’t save. Please try again.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="talent">
      <div>
        <h1>
          <NavIcon name="trend" />
          Rankings &amp; Stats
        </h1>
        <p className="subtitle">Each person sees only their own, on their Talent Portal home page</p>
      </div>
      {shows.length > 1 && (
        <label className="form__field talent-search">
          <span>Show</span>
          <select value={show} onChange={(event) => setShow(event.target.value)}>
            <option value="">All shows</option>
            {shows.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      {all.length === 0 ? (
        <p className="tile muted">Nobody active is on a show yet. Set a show on someone’s Cast/Talent profile first.</p>
      ) : (
        <form className="tile" onSubmit={save} noValidate>
          <table className="data-table fin-table talent-stats-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Show</th>
                {FIELDS.map(([field, label]) => (
                  <th key={field}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.influencer}>
                  <td data-label="Name">
                    <TalentName name={row.name} photo={row.photo}>
                      <strong>{row.name}</strong>
                    </TalentName>
                  </td>
                  <td data-label="Show">
                    {row.show_name}
                    <span className="fin-sub">
                      {[row.season && `Season ${row.season}`, row.week && `Week ${row.week}`].filter(Boolean).join(' · ')}
                    </span>
                  </td>
                  {FIELDS.map(([field, label]) => (
                    <td key={field} data-label={label}>
                      <input
                        inputMode="numeric"
                        aria-label={`${label} for ${row.name}`}
                        value={valueOf(row, field)}
                        onChange={(event) =>
                          setEdits({
                            ...edits,
                            [row.influencer]: { ...edits[row.influencer], [field]: event.target.value },
                          })
                        }
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="talent-save">
            {message && (
              <p className={message.ok ? 'notice notice--success' : 'form__error'} role={message.ok ? 'status' : 'alert'}>
                {message.text}
              </p>
            )}
            <button type="submit" className="button" disabled={saving || !changed.length}>
              {saving ? 'Saving…' : changed.length ? `Save changes (${changed.length})` : 'Save changes'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
