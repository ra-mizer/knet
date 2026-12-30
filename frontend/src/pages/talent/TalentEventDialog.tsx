import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError, fieldErrors } from '../../api'
import { addDays, dayKey, timeInZone, zonedIso } from '../../format'
import { TalentPicker } from './TalentPicker'
import type { TalentCalendarItem } from './types'

interface TalentEventDialogProps {
  /** The item being edited, or null to add one. */
  item: TalentCalendarItem | null
  defaultDay: string
  people: { id: number; name: string }[]
  timeZone: string
  onDone: () => void
  onClose: () => void
}

export function TalentEventDialog({ item, defaultDay, people, timeZone, onDone, onClose }: TalentEventDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const timed = item && !item.all_day
  const firstDay = item ? dayKey(item.start, timeZone) : defaultDay
  const [form, setForm] = useState({
    title: item?.title ?? '',
    location: item?.location ?? '',
    description: item?.description ?? '',
    day: firstDay,
    // All-day items end at midnight, so the last day is the one before.
    lastDay: item ? dayKey(new Date(Math.max(+new Date(item.end) - 1, +new Date(item.start))).toISOString(), timeZone) : firstDay,
    start: timed ? timeInZone(item.start, timeZone) : '09:00',
    end: timed ? timeInZone(item.end, timeZone) : '10:00',
  })
  const [allDay, setAllDay] = useState(item?.all_day ?? false)
  const [everyone, setEveryone] = useState(!item?.influencers?.length)
  const [picked, setPicked] = useState<number[]>(item?.influencers ?? [])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const set = (name: keyof typeof form, value: string) => setForm({ ...form, [name]: value })
  // An end time at or before the start means it runs past midnight.
  const overnight = !allDay && form.end <= form.start
  // Anyone picked who has since left the roster stays on the item.
  const known = new Set(people.map((person) => person.id))
  const former = (item?.influencers ?? [])
    .map((id, index) => ({ id, name: item?.influencer_names?.[index] ?? 'Unknown' }))
    .filter((person) => !known.has(person.id))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const missing: Record<string, string> = {}
    if (!form.day) missing.day = 'Pick a date.'
    if (allDay && (!form.lastDay || form.lastDay < form.day)) missing.lastDay = 'Pick a day on or after the first.'
    if (!allDay && !form.start) missing.start = 'Pick a time.'
    if (!allDay && !form.end) missing.end = 'Pick a time.'
    if (!everyone && !picked.length) missing.influencers = 'Pick at least one person, or choose all talent.'
    setErrors(missing)
    if (Object.keys(missing).length) return
    setSaving(true)
    try {
      await api(item ? `/talent/events/${item.id}/` : '/talent/events/', {
        method: item ? 'PATCH' : 'POST',
        body: JSON.stringify({
          title: form.title,
          location: form.location,
          description: form.description,
          all_day: allDay,
          start: zonedIso(form.day, allDay ? '00:00' : form.start, timeZone),
          end: allDay
            ? zonedIso(addDays(form.lastDay, 1), '00:00', timeZone)
            : zonedIso(overnight ? addDays(form.day, 1) : form.day, form.end, timeZone),
          influencers: everyone ? [] : picked,
        }),
      })
      onDone()
    } catch (err) {
      const fields = fieldErrors(err)
      setErrors(Object.keys(fields).length ? fields : { form: err instanceof ApiError ? err.message : 'Could not save.' })
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!item || !window.confirm(`Delete “${item.title}” from the talent calendar?`)) return
    try {
      await api(`/talent/events/${item.id}/`, { method: 'DELETE' })
      onDone()
    } catch (err) {
      setErrors({ form: err instanceof ApiError ? err.message : 'Could not delete.' })
    }
  }

  const input = (name: keyof typeof form, label: string, type = 'text', placeholder = '') => (
    <label className="form__field">
      <span>{label}</span>
      <input
        type={type}
        value={form[name]}
        placeholder={placeholder}
        onChange={(e) => set(name, e.target.value)}
        aria-invalid={!!errors[name]}
        autoComplete="off"
      />
      {errors[name] && <small className="form__field-error">{errors[name]}</small>}
    </label>
  )

  return (
    <dialog ref={dialogRef} className="dialog" onClose={onClose} aria-labelledby="talent-event-title">
      <form className="form" onSubmit={submit} noValidate>
        <div className="dialog__header">
          <h2 id="talent-event-title">{item ? 'Edit talent item' : 'Add to the talent calendar'}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {errors.form && (
          <p className="form__error" role="alert">
            {errors.form}
          </p>
        )}
        <div className="form__grid">
          {input('title', 'What *', 'text', 'e.g. Wardrobe fitting')}
          {input('location', 'Where')}
        </div>
        <div className="form__grid form__grid--three">
          {input('day', allDay ? 'First day' : 'Date', 'date')}
          {allDay && input('lastDay', 'Last day', 'date')}
          {!allDay && input('start', 'Starts', 'time')}
          {!allDay && input('end', `Ends${overnight ? ' (next day)' : ''}`, 'time')}
        </div>
        <label className="form__check">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          <span>All day</span>
        </label>
        <p className="form__hint">Times are production time ({timeZone.replace(/_/g, ' ')}).</p>
        <TalentPicker
          legend="Who it’s for"
          people={[...people, ...former]}
          everyone={everyone}
          picked={picked}
          onEveryone={setEveryone}
          onPicked={setPicked}
          error={errors.influencers}
        />
        <label className="form__field">
          <span>Details (talent can read these)</span>
          <textarea rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} />
        </label>
        <div className="inline-form__actions">
          <button type="submit" className="button" disabled={saving}>
            {saving ? 'Saving…' : item ? 'Save changes' : 'Add to calendar'}
          </button>
          <button type="button" className="button button--secondary" onClick={onClose}>
            Cancel
          </button>
          {item && (
            <button type="button" className="text-button text-button--danger" onClick={remove}>
              Delete
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
