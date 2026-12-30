import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError } from '../../api'
import { TalentName } from '../../components/TalentPhoto'
import { timeAgo } from '../../format'
import type { TalentRosterRow } from '../talent/types'

interface TalentRowProps {
  person: TalentRosterRow
  /** Whether the table has its Slack column. */
  slackOn: boolean
  onAddLogin: () => void
  onChooseShow: () => void
  onIssued: (row: TalentRosterRow) => void
  onTurnedOff: () => void
}

/** Someone on the talent roster, in the Site Manager's table of users. */
export function TalentRow({ person, slackOn, onAddLogin, onChooseShow, onIssued, onTurnedOff }: TalentRowProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const none = <span className="muted">—</span>

  const run = async (question: string, method: 'POST' | 'DELETE', done: (row: TalentRosterRow) => void) => {
    if (!window.confirm(question)) return
    setBusy(true)
    setError('')
    try {
      done(await api<TalentRosterRow>(`/talent/roster/${person.id}/login/`, { method, body: JSON.stringify({}) }))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const newPassword = () =>
    run(
      person.has_login
        ? `Give ${person.name} a new password? Their current one stops working.`
        : `Turn ${person.name}’s login back on, with a new password?`,
      'POST',
      onIssued,
    )

  return (
    <tr className={person.is_active ? undefined : 'is-inactive'}>
      <td data-label="Name">
        <TalentName name={person.name} photo={person.photo}>
          <strong>{person.name}</strong>
        </TalentName>
        {(person.login_email || person.email) && (
          <span className="fin-sub">{person.login_email || person.email}</span>
        )}
        {person.phone && <span className="fin-sub">{person.phone}</span>}
      </td>
      <td data-label="Role">
        {person.role_display}
        <span className="fin-sub">{person.talent_label}</span>
        <span className="fin-sub">
          {person.show_name ?? 'No show yet'}
          {person.season != null && `, season ${person.season}`}
        </span>
      </td>
      <td data-label="Department">{none}</td>
      <td data-label="Status">
        {person.has_login ? 'Has login' : <span className="muted">{person.login_email ? 'Login off' : 'No login'}</span>}
        {!person.is_active && <span className="fin-sub">Inactive on the roster</span>}
      </td>
      {slackOn && <td data-label="Slack">{none}</td>}
      <td data-label="Joined">{none}</td>
      <td data-label="Last login">
        {person.last_login ? timeAgo(person.last_login) : <span className="muted">Never</span>}
      </td>
      <td className="fin-actions">
        <span className="row-actions">
          <Link to={`/influencers/${person.id}`} className="text-button">
            Profile
          </Link>
          <button type="button" className="text-button" onClick={onChooseShow}>
            {person.show ? 'Show' : 'Set show'}
          </button>
          {person.is_active && !person.login_email && (
            <button type="button" className="text-button" onClick={onAddLogin}>
              Add login
            </button>
          )}
          {person.is_active && person.login_email && (
            <button type="button" className="text-button" onClick={newPassword} disabled={busy}>
              {person.has_login ? 'New password' : 'Turn on'}
            </button>
          )}
          {person.is_active && person.has_login && (
            <button
              type="button"
              className="text-button"
              onClick={() => run(`Turn off ${person.name}’s login? They’ll be signed out.`, 'DELETE', onTurnedOff)}
              disabled={busy}
            >
              Turn off
            </button>
          )}
        </span>
        {error && <small className="form__field-error">{error}</small>}
      </td>
    </tr>
  )
}
