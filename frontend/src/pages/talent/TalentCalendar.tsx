import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { addDays, eventDays, formatDay, formatTimeRange, zonedIso } from '../../format'
import { useFetch } from '../../hooks/useFetch'
import type { CalendarEvent } from '../../types'
import { MonthCalendar, monthGrid } from '../schedule/MonthCalendar'
import '../../components/schedule/schedule.css'
import '../schedule/schedule.css'
import type { TalentCalendarItem } from './types'
import './talent.css'

/** The month calendar draws crew events, so talent items borrow that shape.
 *  Crew schedule items get negative IDs, since the two kinds are numbered separately. */
const asEvent = (item: TalentCalendarItem): CalendarEvent => ({
  id: item.source === 'schedule' ? -item.id : item.id,
  title: item.title,
  description: item.description,
  talent_crew: '',
  event_type: 'production',
  start: item.start,
  end: item.end,
  all_day: item.all_day,
  location: item.location,
  department: null,
  department_name: null,
  attendees: [],
  block: null,
  is_mine: false,
})

interface TalentCalendarProps {
  /** Where the items come from: takes ?start and ?end. */
  path: string
  today: string
  timeZone: string
  /** Change this to fetch the items again. */
  version?: number
  /** Beside the chosen day's heading. */
  dayAction?: (day: string) => ReactNode
  /** Under each of the chosen day's items. */
  itemFooter?: (item: TalentCalendarItem) => ReactNode
}

/** The talent calendar: a month, and the chosen day in full. */
export function TalentCalendar({ path, today, timeZone, version = 0, dayAction, itemFooter }: TalentCalendarProps) {
  // Links can open it on a day: ?date=YYYY-MM-DD.
  const [search] = useSearchParams()
  const linked = search.get('date') ?? ''
  const first = /^\d{4}-\d{2}-\d{2}$/.test(linked) && !Number.isNaN(Date.parse(linked)) ? linked : today
  const [day, setDay] = useState(first)
  const [month, setMonth] = useState(first.slice(0, 7))
  const grid = monthGrid(month)
  const params = new URLSearchParams({
    start: zonedIso(grid[0], '00:00', timeZone),
    end: zonedIso(addDays(grid[41], 1), '00:00', timeZone),
  })
  // The server ignores `v`; it only makes the address new after a change.
  const items = useFetch<TalentCalendarItem[]>(`${path}?${params}&v=${version}`)
  const all = items.data ?? []
  const onDay = all.filter((item) => eventDays(item.start, item.end, timeZone).includes(day))

  return (
    <div className="talent-calendar">
      {items.error && (
        <p className="form__error" role="alert">
          Couldn’t load the calendar. {items.error.message}
        </p>
      )}
      <MonthCalendar
        month={month}
        events={all.map(asEvent)}
        today={today}
        selectedDay={day}
        timeZone={timeZone}
        loading={items.loading}
        onSelectDay={(next) => {
          setDay(next)
          setMonth(next.slice(0, 7))
        }}
        onMonthChange={(next) => {
          setMonth(next)
          setDay(next === today.slice(0, 7) ? today : `${next}-01`)
        }}
      />
      <section aria-labelledby="talent-day">
        <div className="talent-heading">
          <h2 id="talent-day" aria-live="polite">
            {formatDay(day, { weekday: 'long', month: 'long', day: 'numeric' })}
          </h2>
          {dayAction?.(day)}
        </div>
        <CalendarItems
          items={onDay}
          timeZone={timeZone}
          empty={items.data ? 'Nothing on the calendar this day.' : 'Loading…'}
          footer={itemFooter}
        />
      </section>
    </div>
  )
}

export function CalendarItems({
  items,
  timeZone,
  empty,
  footer,
}: {
  items: TalentCalendarItem[]
  timeZone: string
  empty: string
  footer?: (item: TalentCalendarItem) => ReactNode
}) {
  if (!items.length) return <p className="tile muted">{empty}</p>
  return (
    <ul className="tile talent-items">
      {items.map((item) => (
        <li key={`${item.source ?? 'talent'}-${item.id}`} className="talent-item">
          <span className="talent-item__time">
            {item.all_day ? 'All day' : formatTimeRange(item.start, item.end, timeZone)}
          </span>
          <div className="talent-item__body">
            <strong>{item.title}</strong>
            {item.location && <span className="muted">{item.location}</span>}
            {item.description && <p className="talent-text">{item.description}</p>}
            {footer?.(item)}
          </div>
        </li>
      ))}
    </ul>
  )
}
