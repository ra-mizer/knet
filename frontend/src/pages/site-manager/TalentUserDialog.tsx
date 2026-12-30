import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes } from 'react'
import { api, ApiError, fieldErrors } from '../../api'
import { ROLE_LABELS, type Role } from '../../auth/roles'
import { useFetch } from '../../hooks/useFetch'
import { TALENT_TYPES, type Show, type TalentType } from '../../types'
import type { TalentRosterRow } from '../talent/types'

/** What the form starts with: someone on the roster, or details typed so far. */
export interface TalentDraft {
  influencer?: number
  name?: string
  email?: string
  phone?: string
}

interface TalentUserDialogProps {
  draft: TalentDraft
  roster: TalentRosterRow[]
  otherRoles: Role[]
  /** Switched the role back to one of the crew's. */
  onChooseOther: () => void
  onSaved: (saved: TalentRosterRow) => void
  onClose: () => void
}

/** Add user, for the Talent role: a login for someone on the roster, or someone new. */
export function TalentUserDialog({ draft, roster, otherRoles, onChooseOther, onSaved, onClose }: TalentUserDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const withoutLogin = roster.filter((person) => person.is_active && !person.login_email)
  const rosterEmail = (id: string) => roster.find((person) => String(person.id) === id)?.email ?? ''
  const rosterShow = (id: string) => {
    const person = roster.find((row) => String(row.id) === id)
    return { show: String(person?.show ?? ''), season: String(person?.season ?? '') }
  }
  const shows = useFetch<Show[]>('/shows/')
  // Empty means someone new.
  const [influencer, setInfluencer] = useState(draft.influencer ? String(draft.influencer) : '')
  const [form, setForm] = useState({
    name: draft.name ?? '',
    talent_type: 'influencer' as TalentType,
    talent_type_other: '',
    phone: draft.phone ?? '',
    email: draft.email || (draft.influencer ? rosterEmail(String(draft.influencer)) : ''),
    password: '',
    ...rosterShow(String(draft.influencer ?? '')),
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const set = (name: keyof typeof form, value: string) => setForm({ ...form, [name]: value })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const missing: Record<string, string> = {}
    if (!form.show) missing.show = 'Pick their show.'
    if (!/^([1-9]\d{0,2})?$/.test(form.season.trim())) missing.season = 'Enter a whole number.'
    if (Object.keys(missing).length) {
      setErrors(missing)
      return
    }
    setSaving(true)
    setErrors({})
    const show = { show: Number(form.show), season: form.season.trim() ? Number(form.season) : null }
    try {
      onSaved(
        await api<TalentRosterRow>(influencer ? `/talent/roster/${influencer}/login/` : '/talent/roster/', {
          method: 'POST',
          body: JSON.stringify(
            influencer ? { email: form.email, password: form.password, ...show } : { ...form, ...show },
          ),
        }),
      )
    } catch (err) {
      const fields = fieldErrors(err)
      setErrors(
        Object.keys(fields).length
          ? fields
          : { form: err instanceof ApiError ? err.message : 'Something went wrong. Please try again.' },
      )
      setSaving(false)
    }
  }

  const field = (name: keyof typeof form, label: string, props: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="form__field">
      <span>
        {label}
        {props.required && <span aria-hidden="true"> *</span>}
      </span>
      <input
        value={form[name]}
        onChange={(event) => set(name, event.target.value)}
        aria-invalid={!!errors[name]}
        autoComplete="off"
        {...props}
      />
      {errors[name] && <small className="form__field-error">{errors[name]}</small>}
    </label>
  )

  return (
    <dialog ref={dialogRef} className="dialog" onClose={onClose} aria-labelledby="talent-user-title">
      <form className="form" onSubmit={submit} noValidate>
        <div className="dialog__header">
          <h2 id="talent-user-title">Add talent user</h2>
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
          <label className="form__field">
            <span>Role</span>
            <select value="talent" onChange={onChooseOther}>
              {otherRoles.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
              <option value="talent">{ROLE_LABELS.talent}</option>
            </select>
          </label>
          <label className="form__field">
            <span>Who</span>
            <select
              value={influencer}
              onChange={(event) => {
                setInfluencer(event.target.value)
                const id = event.target.value
                setForm({ ...form, ...rosterShow(id), ...(id ? { email: rosterEmail(id) } : {}) })
              }}
            >
              <option value="">Someone new</option>
              <optgroup label="On the roster, no login yet">
                {withoutLogin.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          {!influencer && (
            <>
              {field('name', 'Name', { required: true, maxLength: 150 })}
              {field('phone', 'Phone', { type: 'tel' })}
              <label className="form__field">
                <span>Type of talent</span>
                <select value={form.talent_type} onChange={(event) => set('talent_type', event.target.value)}>
                  {TALENT_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>
                      {type.label}
                    </option>
                  ))}
                </select>
              </label>
              {form.talent_type === 'other' ? (
                field('talent_type_other', 'What type?', { maxLength: 60 })
              ) : (
                <div aria-hidden="true" />
              )}
            </>
          )}
          <label className="form__field">
            <span>
              Show<span aria-hidden="true"> *</span>
            </span>
            <select
              value={form.show}
              onChange={(event) => set('show', event.target.value)}
              aria-invalid={!!errors.show}
              required
            >
              <option value="">Pick a show</option>
              {shows.data?.map((show) => (
                <option key={show.id} value={show.id}>
                  {show.name}
                </option>
              ))}
            </select>
            {errors.show && <small className="form__field-error">{errors.show}</small>}
            {shows.data?.length === 0 && (
              <small className="form__field-error">Add a show first, under Director Dashboard &gt; Shows.</small>
            )}
          </label>
          {field('season', 'Season (optional)', { inputMode: 'numeric', maxLength: 3 })}
          {field('email', 'Login email', { type: 'email', required: true })}
          {field('password', 'Password', { type: 'password', autoComplete: 'new-password' })}
        </div>
        <p className="form__hint">
          Leave the password blank to generate one you can share with them. Their login only opens the Talent Portal.
          {!influencer && ' They’re added to the Cast/Talent roster too.'}
        </p>
        <div className="inline-form__actions">
          <button type="submit" className="button" disabled={saving}>
            {saving ? 'Saving…' : 'Add talent user'}
          </button>
          <button type="button" className="button button--secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  )
}
