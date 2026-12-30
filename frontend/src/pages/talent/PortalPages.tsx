import type { ReactNode } from 'react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { NavIcon, type NavIconName } from '../../components/NavIcon'
import { addDays, dayKey, formatDateTime, formatDay, weekStart } from '../../format'
import { useFetch } from '../../hooks/useFetch'
import { MEAL_TYPES } from '../../types'
import '../dashboard/dashboard.css'
import '../departments/culinary/culinary.css'
import { TalentCalendar } from './TalentCalendar'
import type { PortalAnnouncement, PortalMenuItem, PortalMessage, PortalOverview } from './types'
import './talent.css'

/** Heading for each portal page, once we know the production's date and time zone. */
export function PortalPage({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: NavIconName
  title: string | ((overview: PortalOverview) => string)
  subtitle: string
  children: (overview: PortalOverview) => ReactNode
}) {
  const overview = useFetch<PortalOverview>('/talent-portal/overview/')
  if (!overview.data) {
    if (overview.loading) return <p className="loading">Loading…</p>
    return (
      <section>
        <h1>Talent Portal</h1>
        <p className="form__error" role="alert">
          {overview.error?.message ?? 'Couldn’t load this page.'}
        </p>
      </section>
    )
  }
  return (
    <section className="talent">
      <div>
        <h1>
          <NavIcon name={icon} />
          {typeof title === 'function' ? title(overview.data) : title}
        </h1>
        <p className="subtitle">{subtitle}</p>
      </div>
      {children(overview.data)}
    </section>
  )
}

export function LatestMessage() {
  const messages = useFetch<PortalMessage[]>('/talent-portal/messages/')
  const latest = messages.data?.[0]
  if (!latest) return null
  return (
    <section aria-labelledby="talent-latest">
      <div className="talent-heading">
        <h2 id="talent-latest">Latest message</h2>
        <Link to="/talent/messages">All messages</Link>
      </div>
      <div className="tile">
        <Message message={latest} />
      </div>
    </section>
  )
}

export function Announcements({ timeZone }: { timeZone: string }) {
  const announcements = useFetch<PortalAnnouncement[]>('/talent-portal/announcements/')
  return (
    <section aria-labelledby="talent-announcements">
      <div className="talent-heading">
        <h2 id="talent-announcements">Announcements</h2>
      </div>
      <div className="tile">
        {!announcements.data && (
          <p className="muted">{announcements.error ? 'Couldn’t load the announcements.' : 'Loading…'}</p>
        )}
        {announcements.data?.length === 0 && <p className="muted">No announcements.</p>}
        <ul className="announcements">
          {announcements.data?.map((item) => (
            <li key={item.id} className="announcement">
              <h3>
                {item.pinned && <span className="badge">Pinned</span>}
                {item.title}
              </h3>
              {item.body && <p className="talent-text">{item.body}</p>}
              <p className="announcement__meta">
                {item.created_by_name ? `${item.created_by_name} · ` : ''}
                {formatDay(dayKey(item.created_at, timeZone), { month: 'short', day: 'numeric' })}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function Message({ message }: { message: PortalMessage }) {
  return (
    <>
      <p className="talent-text">{message.body}</p>
      <p className="announcement__meta">
        {message.sent_by_name ? `${message.sent_by_name} · ` : ''}
        {formatDateTime(message.created_at)}
      </p>
    </>
  )
}

export function PortalCalendarPage() {
  return (
    <PortalPage icon="calendar" title="Calendar" subtitle="Your calls, shoots and events, in production time">
      {({ today, time_zone }) => <TalentCalendar path="/talent-portal/calendar/" today={today} timeZone={time_zone} />}
    </PortalPage>
  )
}

export function PortalMessagesPage() {
  const messages = useFetch<PortalMessage[]>('/talent-portal/messages/')
  return (
    <PortalPage icon="mail" title="Messages" subtitle="Texts from production">
      {() => (
        <div className="tile">
          {!messages.data && (
            <p className="muted">{messages.error ? 'Couldn’t load your messages.' : 'Loading…'}</p>
          )}
          {messages.data?.length === 0 && <p className="muted">No messages yet.</p>}
          <ul className="announcements">
            {messages.data?.map((message) => (
              <li key={message.id} className="announcement">
                <Message message={message} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </PortalPage>
  )
}

export function PortalMenuPage() {
  return (
    <PortalPage icon="utensils" title="Menu" subtitle="What’s being served this week">
      {({ today }) => <MenuWeek today={today} />}
    </PortalPage>
  )
}

function MenuWeek({ today }: { today: string }) {
  const [monday, setMonday] = useState(() => weekStart(today))
  const sunday = addDays(monday, 6)
  const menu = useFetch<PortalMenuItem[]>(`/talent-portal/menu/?start=${monday}&end=${sunday}`)
  const short = (day: string) => formatDay(day, { month: 'short', day: 'numeric' })
  // useFetch keeps the last week on screen while the next one loads.
  const items = (menu.data ?? []).filter((item) => item.date >= monday && item.date <= sunday)
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((day) =>
    items.some((item) => item.date === day),
  )

  return (
    <>
      <div className="talent-week">
        <button type="button" className="icon-button" onClick={() => setMonday(addDays(monday, -7))} aria-label="Previous week">
          ‹
        </button>
        <h2 aria-live="polite">
          {short(monday)} – {short(sunday)}
        </h2>
        <button type="button" className="icon-button" onClick={() => setMonday(addDays(monday, 7))} aria-label="Next week">
          ›
        </button>
        {monday !== weekStart(today) && (
          <button type="button" className="text-button" onClick={() => setMonday(weekStart(today))}>
            This week
          </button>
        )}
      </div>
      {menu.error && <p className="form__error">Couldn’t load the menu.</p>}
      {menu.data && days.length === 0 && <p className="tile muted">No menu posted for this week yet.</p>}
      {days.map((day) => (
        <section key={day} aria-labelledby={`menu-${day}`}>
          <div className="talent-heading">
            <h2 id={`menu-${day}`}>
              {formatDay(day, { weekday: 'long', month: 'long', day: 'numeric' })}
              {day === today && ' (today)'}
            </h2>
          </div>
          <div className="menu-day__meals">
            {MEAL_TYPES.map((meal) => ({
              ...meal,
              items: items.filter((item) => item.date === day && item.meal === meal.value),
            }))
              .filter((meal) => meal.items.length)
              .map((meal) => (
                <section key={meal.value} className="tile menu-meal" aria-label={meal.label}>
                  <h3 className="menu-meal__title">{meal.label}</h3>
                  <ul className="menu-meal__items">
                    {meal.items.map((item) => (
                      <li key={item.id}>
                        <span className="menu-meal__name">{item.name}</span>
                        {item.ingredients.length > 0 && (
                          <p className="menu-meal__notes muted">{item.ingredients.join(', ')}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
          </div>
        </section>
      ))}
    </>
  )
}
