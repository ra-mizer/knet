import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/useAuth'
import { Avatar } from '../../components/Avatar'
import { addDays, dayKey, eventDays, formatDay, formatTime, formatTimeRange, timeAgo, weekStart, zonedIso } from '../../format'
import { useFetch } from '../../hooks/useFetch'
import { SlackLink } from '../dashboard/SlackLink'
import { WeatherSection } from '../dashboard/WeatherSection'
import { Announcements, LatestMessage, PortalPage } from './PortalPages'
import type { InstagramFeed, PortalOverview, PortalShow, TalentCalendarItem } from './types'

const INSTAGRAM = 'https://www.instagram.com/battlehouselive/'

/** What talent see first: the weather, today, the week, and how they're doing on their show. */
export function PortalHomePage() {
  const { user, setUser } = useAuth()
  return (
    <PortalPage icon="star" title={({ name }) => `Welcome, ${name}`} subtitle="Talent Portal">
      {(overview) => (
        <div className="talent-home">
          <div className="talent-home__main">
            <WeatherSection path="/talent-portal/weather/" canEdit={false} />
            <TodayAndWeek overview={overview} />
            {user?.slack_invite_url && !user.slack_joined && (
              <SlackLink url={user.slack_invite_url} onJoined={setUser} forTalent />
            )}
            <LatestMessage />
            <Announcements timeZone={overview.time_zone} />
          </div>
          <aside className="talent-home__side" aria-label="Your show">
            <ShowCard />
            <InstagramCard />
          </aside>
        </div>
      )}
    </PortalPage>
  )
}

function TodayAndWeek({ overview }: { overview: PortalOverview }) {
  const { today, time_zone: timeZone } = overview
  const monday = weekStart(today)
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index))
  const params = new URLSearchParams({
    start: zonedIso(monday, '00:00', timeZone),
    end: zonedIso(addDays(monday, 7), '00:00', timeZone),
  })
  const items = useFetch<TalentCalendarItem[]>(`/talent-portal/calendar/?${params}`)
  const on = (day: string) =>
    (items.data ?? [])
      .filter((item) => eventDays(item.start, item.end, timeZone).includes(day))
      .sort((a, b) => Number(b.all_day) - Number(a.all_day) || a.start.localeCompare(b.start))
  const todays = on(today)

  // Where the week doesn't fit (phones), start it at today.
  const week = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const list = week.current
    const current = list?.querySelector<HTMLElement>('.is-today')
    if (list && current) list.scrollLeft = current.offsetLeft - list.offsetLeft
  }, [])

  return (
    <>
      <section aria-labelledby="talent-today">
        <div className="talent-heading">
          <h2 id="talent-today">Today, {formatDay(today, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
        </div>
        {todays.length === 0 ? (
          <p className="tile muted">
            {items.data ? 'Nothing on your calendar today.' : items.error ? 'Couldn’t load your calendar.' : 'Loading…'}
          </p>
        ) : (
          <ol className="tile talent-strip" tabIndex={0} aria-labelledby="talent-today">
            {todays.map((item) => (
              <li key={`${item.source}-${item.id}`} className="talent-strip__item">
                <span className="week__time">
                  {item.all_day ? 'All day' : formatTimeRange(item.start, item.end, timeZone)}
                </span>
                <strong>{item.title}</strong>
                {item.location && <span className="muted">{item.location}</span>}
                {item.description && <p className="talent-text">{item.description}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="talent-week">
        <div className="talent-heading">
          <h2 id="talent-week">This week</h2>
          <Link to="/talent/calendar">Month’s schedule</Link>
        </div>
        <ol ref={week} className="week talent-week-row" tabIndex={0} aria-labelledby="talent-week">
          {days.map((day) => (
            <li key={day} className={`week__day${day === today ? ' is-today' : ''}`}>
              <p className="week__date">
                <span>{formatDay(day, { weekday: 'short' })}</span>
                <strong>{formatDay(day, { month: 'short', day: 'numeric' })}</strong>
              </p>
              {on(day).length === 0 ? (
                <p className="week__empty">—</p>
              ) : (
                <ul className="week__events">
                  {on(day).map((item) => (
                    <li key={`${item.source}-${item.id}`} className="week__event">
                      <Link to={`/talent/calendar?date=${day}`}>
                        <span className="week__time">
                          {item.all_day
                            ? 'All day'
                            : dayKey(item.start, timeZone) < day
                              ? `Until ${formatTime(item.end, timeZone)}` // Overnight, from the day before.
                              : formatTime(item.start, timeZone)}
                        </span>
                        {item.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}

function ShowCard() {
  const { user } = useAuth()
  const { data, error } = useFetch<PortalShow>('/talent-portal/show/')
  const number = (value: number | null) => (value === null ? '—' : value.toLocaleString())
  return (
    <section className="tile" aria-labelledby="talent-show">
      <h2 id="talent-show" className="talent-side__title">
        Your show
      </h2>
      {!data && <p className="muted">{error ? 'Couldn’t load your show.' : 'Loading…'}</p>}
      {data && !data.show && <p className="muted">You’re not on a show yet. Production will add you.</p>}
      {data?.show && (
        <>
          {user && <Avatar person={user} size={72} className="talent-show__photo" />}
          <p className="talent-show__name">{data.show.name}</p>
          <p className="muted talent-show__when">
            {[
              data.show.season && `Season ${data.show.season}`,
              data.show.week && `Week ${data.show.week}`,
              data.show.status_display,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p className="talent-rank">
            <span className="talent-rank__label">Your ranking</span>
            {data.rank === null ? (
              <span className="muted">Not posted yet</span>
            ) : (
              <>
                <strong className="talent-rank__number">#{data.rank}</strong>
                {data.cast_size >= data.rank && <span className="muted">of {data.cast_size}</span>}
              </>
            )}
          </p>
          <dl className="talent-stats">
            <div>
              <dt>Votes</dt>
              <dd>{number(data.votes)}</dd>
            </div>
            <div>
              <dt>Challenges won</dt>
              <dd>{number(data.challenge_wins)}</dd>
            </div>
            <div>
              <dt>Challenges played</dt>
              <dd>{data.challenges_played}</dd>
            </div>
          </dl>
        </>
      )}
    </section>
  )
}

function InstagramCard() {
  const { data } = useFetch<InstagramFeed>('/talent-portal/instagram/')
  return (
    <section className="tile" aria-labelledby="talent-instagram">
      <h2 id="talent-instagram" className="talent-side__title">
        Instagram
      </h2>
      {data?.posts.length ? (
        <ul className="talent-posts">
          {data.posts.map((post) => (
            <InstagramPost key={post.id} post={post} />
          ))}
        </ul>
      ) : (
        <p className="muted">See the latest from the show on Instagram.</p>
      )}
      <a href={INSTAGRAM} target="_blank" rel="noreferrer">
        @battlehouselive <span aria-hidden="true">↗</span>
      </a>
    </section>
  )
}

function InstagramPost({ post }: { post: InstagramFeed['posts'][number] }) {
  // Instagram's picture addresses expire, so one can stop loading.
  const [broken, setBroken] = useState(false)
  return (
    <li>
      <a href={post.url} target="_blank" rel="noreferrer" className="talent-post">
        {post.image && !broken && <img src={post.image} alt="" loading="lazy" onError={() => setBroken(true)} />}
        <span className="talent-post__caption">{post.caption || 'View this post'}</span>
        {post.posted_at && <span className="muted">{timeAgo(post.posted_at)}</span>}
      </a>
    </li>
  )
}
