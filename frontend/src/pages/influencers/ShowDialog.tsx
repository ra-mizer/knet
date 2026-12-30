import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError, fieldErrors } from '../../api'
import { useFetch } from '../../hooks/useFetch'
import type { Show } from '../../types'

interface ShowDialogProps {
  person: { id: number; name: string; show: number | null; season: number | null; week: number | null }
  onSaved: () => void
  onClose: () => void
}

/** Site Managers, Directors and Assistants: put someone on a show, or change it. */
export function ShowDialog({ person, onSaved, onClose }: ShowDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const shows = useFetch<Show[]>('/shows/')
  const [show, setShow] = useState(person.show ? String(person.show) : '')
  const [season, setSeason] = useState(person.season ? String(person.season) : '')
  const [week, setWeek] = useState(person.week ? String(person.week) : '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if ([season, week].some((value) => !/^([1-9]\d{0,2})?$/.test(value.trim()))) {
      setError('Season and week are whole numbers. Leave them blank if you’re not sure.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await api(`/influencers/${person.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({
          show: show ? Number(show) : null,
          season: show && season.trim() ? Number(season) : null,
          week: show && week.trim() ? Number(week) : null,
        }),
      })
      onSaved()
    } catch (err) {
      setError(Object.values(fieldErrors(err))[0] ?? (err instanceof ApiError ? err.message : 'Couldn’t save.'))
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="dialog" onClose={onClose} aria-labelledby="show-dialog-title">
      <form className="form" onSubmit={save} noValidate>
        <div className="dialog__header">
          <h2 id="show-dialog-title">{person.name}’s show</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {error && (
          <p className="form__error" role="alert">
            {error}
          </p>
        )}
        <label className="form__field">
          <span>Show</span>
          <select value={show} onChange={(event) => setShow(event.target.value)}>
            <option value="">No show</option>
            {shows.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        {show && (
          <div className="form__grid">
            <label className="form__field">
              <span>Season (optional)</span>
              <input inputMode="numeric" value={season} onChange={(event) => setSeason(event.target.value)} />
            </label>
            <label className="form__field">
              <span>Week (optional)</span>
              <input inputMode="numeric" value={week} onChange={(event) => setWeek(event.target.value)} />
            </label>
          </div>
        )}
        <div className="inline-form__actions">
          <button type="submit" className="button" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="button button--secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  )
}
