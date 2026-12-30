import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, fieldErrors } from '../../api'
import { useAuth } from '../../auth/useAuth'
import { NavIcon } from '../../components/NavIcon'
import { TalentName } from '../../components/TalentPhoto'
import { formatDateTime } from '../../format'
import { useFetch } from '../../hooks/useFetch'
import type { ProductionSettings } from '../../types'
import '../staff-manager/staff-manager.css'
import { TalentCalendar } from './TalentCalendar'
import { TalentEventDialog } from './TalentEventDialog'
import { TalentPicker } from './TalentPicker'
import type { TalentCalendarItem, TalentMessage, TalentRosterRow } from './types'
import './talent.css'

const MAX_LENGTH = 1000

/** Directors, Assistants and Site Managers: what's on the talent-only calendar. */
export function TalentCalendarPage() {
  const production = useFetch<ProductionSettings>('/production/')
  const roster = useFetch<TalentRosterRow[]>('/talent/roster/')
  const [dialog, setDialog] = useState<{ item: TalentCalendarItem | null; day: string } | null>(null)
  const [version, setVersion] = useState(0)

  if (!production.data || !roster.data) {
    return production.error || roster.error ? (
      <p className="form__error">Couldn’t load the talent calendar.</p>
    ) : (
      <p className="loading">Loading…</p>
    )
  }
  const { today, time_zone: timeZone } = production.data

  return (
    <section className="talent">
      <div className="page-header">
        <div>
          <h1>
            <NavIcon name="star" />
            Talent Calendar
          </h1>
          <p className="subtitle">Only talent see this in their portal. It stays off the crew’s schedule.</p>
        </div>
        <button type="button" className="button" onClick={() => setDialog({ item: null, day: today })}>
          + Add item
        </button>
      </div>
      <TalentCalendar
        path="/talent/events/"
        today={today}
        timeZone={timeZone}
        version={version}
        dayAction={(day) => (
          <button type="button" className="text-button" onClick={() => setDialog({ item: null, day })}>
            + Add to this day
          </button>
        )}
        itemFooter={(item) => (
          <span className="talent-item__footer">
            <span className="muted talent-item__people">
              For{' '}
              {item.influencers?.length
                ? item.influencers.map((id, index) => (
                    <TalentName
                      key={id}
                      name={item.influencer_names?.[index] ?? 'Unknown'}
                      photo={roster.data?.find((person) => person.id === id)?.photo}
                      size={22}
                    />
                  ))
                : 'all talent'}
            </span>
            <button type="button" className="text-button" onClick={() => setDialog({ item, day: today })}>
              Edit
            </button>
          </span>
        )}
      />
      {dialog && (
        <TalentEventDialog
          item={dialog.item}
          defaultDay={dialog.day}
          people={roster.data}
          timeZone={timeZone}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null)
            setVersion(version + 1)
          }}
        />
      )}
    </section>
  )
}

/** Directors, Assistants and Site Managers: text all talent, or some of them. */
export function TalentTextsPage() {
  const { user } = useAuth()
  const roster = useFetch<TalentRosterRow[]>('/talent/roster/')
  const messages = useFetch<TalentMessage[]>('/talent/messages/')
  const [body, setBody] = useState('')
  const [everyone, setEveryone] = useState(true)
  const [picked, setPicked] = useState<number[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [sending, setSending] = useState(false)

  // Slack messages go out in the background, so check back while any are on their way.
  const { data: history, reload } = messages
  useEffect(() => {
    const recent = history?.some(
      (message) =>
        Date.now() - new Date(message.created_at).getTime() < 120_000 &&
        message.recipients.some((recipient) => recipient.slack_status === 'pending'),
    )
    if (!recent) return
    const timer = window.setTimeout(reload, 2000)
    return () => window.clearTimeout(timer)
  }, [history, reload])

  const people = roster.data ?? []
  const count = everyone ? people.length : picked.length

  const send = async (event: FormEvent) => {
    event.preventDefault()
    if (!window.confirm(`Send this to ${count} ${count === 1 ? 'person' : 'people'}? It can’t be unsent.`)) return
    setSending(true)
    setErrors({})
    try {
      await api('/talent/messages/', {
        method: 'POST',
        body: JSON.stringify(everyone ? { body, to_everyone: true } : { body, influencers: picked }),
      })
      setBody('')
      setPicked([])
      messages.reload()
    } catch (err) {
      const fields = fieldErrors(err)
      setErrors(Object.keys(fields).length ? fields : { form: err instanceof ApiError ? err.message : 'Couldn’t send it.' })
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="talent">
      <div>
        <h1>
          <NavIcon name="mail" />
          Text Talent
        </h1>
        <p className="subtitle">Sent as a private Slack message to each person, and kept in their portal</p>
      </div>
      {user?.slack_available === false && (
        <p className="notice notice--error" role="status">
          Slack isn’t set up on this server, so texts only show in the Talent Portal.
        </p>
      )}
      <form className="tile form" onSubmit={send} noValidate>
        {errors.form && (
          <p className="form__error" role="alert">
            {errors.form}
          </p>
        )}
        <label className="form__field">
          <span>Message</span>
          <textarea
            rows={4}
            value={body}
            maxLength={MAX_LENGTH}
            onChange={(e) => setBody(e.target.value)}
            placeholder="e.g. Vans leave the hotel at 8:30 tomorrow, not 9."
          />
          {errors.body && <small className="form__field-error">{errors.body}</small>}
        </label>
        <TalentPicker
          legend="Send to"
          people={people}
          everyone={everyone}
          picked={picked}
          onEveryone={setEveryone}
          onPicked={setPicked}
          error={errors.influencers}
        />
        <div className="inline-form__actions">
          <button type="submit" className="button" disabled={sending || !body.trim() || !count}>
            {sending ? 'Sending…' : `Send to ${count} ${count === 1 ? 'person' : 'people'}`}
          </button>
        </div>
      </form>

      <section aria-labelledby="talent-sent">
        <div className="talent-heading">
          <h2 id="talent-sent">Sent</h2>
        </div>
        <div className="tile">
          {!messages.data && <p className="muted">{messages.error ? 'Couldn’t load sent texts.' : 'Loading…'}</p>}
          {messages.data?.length === 0 && <p className="muted">Nothing sent yet.</p>}
          <ul className="talent-sent">
            {messages.data?.map((message) => (
              <SentMessage key={message.id} message={message} />
            ))}
          </ul>
        </div>
      </section>
    </section>
  )
}

function SentMessage({ message }: { message: TalentMessage }) {
  const { recipients } = message
  const sent = recipients.filter((recipient) => recipient.slack_status === 'sent').length
  const pending = recipients.filter((recipient) => recipient.slack_status === 'pending').length
  return (
    <li>
      <p className="talent-text">{message.body}</p>
      <p className="muted talent-sent__meta">
        {message.sent_by_name ? `${message.sent_by_name} · ` : ''}
        {formatDateTime(message.created_at)} · {message.to_everyone ? 'All talent' : 'Picked people'}
      </p>
      <details>
        <summary>
          {sent} of {recipients.length} sent on Slack
          {pending > 0 && `, ${pending} still sending`}
        </summary>
        <ul className="talent-sent__people">
          {recipients.map((recipient) => (
            <li key={recipient.influencer}>
              <TalentName name={recipient.name} photo={recipient.photo} size={24} />
              <span className={recipient.slack_status === 'sent' ? 'muted' : 'talent-sent__problem'}>
                {recipient.slack_status_display}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </li>
  )
}

/** Directors, Assistants and Site Managers: who can log into the Talent Portal. */
export function TalentLoginsPage() {
  const roster = useFetch<TalentRosterRow[]>('/talent/roster/')
  const [search, setSearch] = useState('')
  const [issued, setIssued] = useState<TalentRosterRow | null>(null)
  const query = search.trim().toLowerCase()
  const visible = (roster.data ?? []).filter((person) =>
    `${person.name} ${person.email} ${person.login_email ?? ''}`.toLowerCase().includes(query),
  )
  const withLogin = roster.data?.filter((person) => person.has_login).length ?? 0

  return (
    <section className="talent">
      <div>
        <h1>
          <NavIcon name="user" />
          Talent Logins
        </h1>
        <p className="subtitle">
          Who can open the Talent Portal{roster.data ? ` · ${withLogin} of ${roster.data.length} have a login` : ''}
        </p>
      </div>
      {issued?.temporary_password && (
        <p className="notice notice--success" role="status">
          {issued.name} logs in with <strong>{issued.login_email}</strong> and the password{' '}
          <code className="temp-password">{issued.temporary_password}</code>. Send it to them now; it won’t be shown
          again.
        </p>
      )}
      <label className="form__field talent-search">
        <span>Search</span>
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or email" />
      </label>
      <div className="tile">
        {!roster.data && <p className="muted">{roster.error ? 'Couldn’t load the roster.' : 'Loading…'}</p>}
        {roster.data && visible.length === 0 && (
          <p className="muted">
            {query ? 'No one matches.' : 'No active talent.'} <Link to="/influencers">Open the roster</Link>
          </p>
        )}
        <ul className="talent-logins">
          {visible.map((person) => (
            <LoginRow
              key={person.id}
              person={person}
              onIssued={(row) => {
                setIssued(row)
                roster.reload()
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
              onRevoked={() => {
                setIssued(null)
                roster.reload()
              }}
            />
          ))}
        </ul>
      </div>
    </section>
  )
}

function LoginRow({
  person,
  onIssued,
  onRevoked,
}: {
  person: TalentRosterRow
  onIssued: (row: TalentRosterRow) => void
  onRevoked: () => void
}) {
  const [email, setEmail] = useState(person.login_email ?? person.email)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Once an account exists its email is changed by the person, on their Account page.
  const isNew = !person.login_email

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const issue = () =>
    run(async () => {
      if (person.has_login && !window.confirm(`Give ${person.name} a new password? Their current one stops working.`)) return
      onIssued(
        await api<TalentRosterRow>(`/talent/roster/${person.id}/login/`, {
          method: 'POST',
          body: JSON.stringify(isNew ? { email } : {}),
        }),
      )
    })
  const revoke = () =>
    run(async () => {
      if (!window.confirm(`Turn off ${person.name}’s login? They’ll be signed out.`)) return
      await api(`/talent/roster/${person.id}/login/`, { method: 'DELETE' })
      onRevoked()
    })

  return (
    <li className="talent-login">
      <div>
        <TalentName name={person.name} photo={person.photo} size={32}>
          <Link to={`/influencers/${person.id}`}>{person.name}</Link>
        </TalentName>
        <span className="muted talent-login__meta">
          {person.has_login
            ? person.last_login
              ? `Last logged in ${formatDateTime(person.last_login)}`
              : 'Hasn’t logged in yet'
            : person.login_email
              ? 'Login is off'
              : 'No login'}
        </span>
      </div>
      {isNew ? (
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email they’ll log in with"
          aria-label={`Login email for ${person.name}`}
          autoComplete="off"
        />
      ) : (
        <span className="talent-login__email">{person.login_email}</span>
      )}
      <span className="row-actions">
        <button type="button" className="text-button" onClick={issue} disabled={busy || (isNew && !email.trim())}>
          {person.has_login ? 'New password' : isNew ? 'Create login' : 'Turn on'}
        </button>
        {person.has_login && (
          <button type="button" className="text-button text-button--danger" onClick={revoke} disabled={busy}>
            Turn off
          </button>
        )}
      </span>
      {error && (
        <p className="form__field-error talent-login__error" role="alert">
          {error}
        </p>
      )}
    </li>
  )
}
