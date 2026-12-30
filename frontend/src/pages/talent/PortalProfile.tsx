import { useState, type FormEvent, type InputHTMLAttributes } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, fieldErrors } from '../../api'
import type { User } from '../../auth/roles'
import { useAuth } from '../../auth/useAuth'
import { TalentPhoto } from '../../components/TalentPhoto'
import { RowsEditor, type Row } from '../../components/RowsEditor'
import { useFetch } from '../../hooks/useFetch'
import { INFLUENCER_PLATFORMS, type TravelArrangement } from '../../types'
import { EMERGENCY_FIELDS, filledRows, LINK_FIELDS, REPRESENTATION_FIELDS } from '../influencers/profileLists'
import { TravelFormDialog } from '../influencers/TravelFormDialog'
import { TravelList } from '../influencers/TravelList'
import { MediaList } from './MediaPages'
import { PortalPage } from './PortalPages'
import { MyFiles } from './ProfileFiles'
import type { PortalProfile, TalentMedia } from './types'

const TEXT_FIELDS = [
  'bio',
  'platform',
  'handle',
  'phone',
  'email',
  'address',
  'allergies',
  'food_allergies',
  'dietary_preferences',
  'disabilities',
  'needs',
  'agent_name',
  'agent_phone',
  'agent_email',
  'travel_needs',
  'lodging_needs',
] as const
const LIST_FIELDS = ['links', 'emergency_contacts', 'representation'] as const
type TextField = (typeof TEXT_FIELDS)[number]
type ListField = (typeof LIST_FIELDS)[number]

/** Talent: their own profile. The crew sees the same details under Cast/Talent. */
export function PortalProfilePage() {
  const { setUser } = useAuth()
  const profile = useFetch<PortalProfile>('/talent-portal/profile/')
  // The menu bar and the top of this page both show it.
  const photoChanged = () => {
    profile.reload()
    api<User>('/auth/me/')
      .then(setUser)
      .catch(() => {}) // The menu bar catches up on the next page load.
  }
  return (
    <PortalPage icon="user" title="Profile" subtitle="What production knows about you. Keep it up to date.">
      {() =>
        profile.data ? (
          <>
            <Summary profile={profile.data} />
            <DetailsForm profile={profile.data} />
            <Travel />
            <MyFiles onPhotoChange={photoChanged} />
            <SentMedia />
          </>
        ) : (
          <p className="tile muted">{profile.error ? 'Couldn’t load your profile.' : 'Loading…'}</p>
        )
      }
    </PortalPage>
  )
}

function Summary({ profile }: { profile: PortalProfile }) {
  return (
    <div className="tile">
      <div className="profile-summary">
        <TalentPhoto name={profile.name} photo={profile.photo} size={96} />
        <div>
          <p className="talent-show__name">{profile.name}</p>
          <p className="muted talent-show__when">
        {[
          profile.talent_label,
          profile.show_name ?? 'Not on a show yet',
          profile.season && `Season ${profile.season}`,
          profile.week && `Week ${profile.week}`,
        ]
          .filter(Boolean)
          .join(' · ')}
          </p>
          <a href="#pictures">{profile.photo ? 'Change profile picture' : 'Add a profile picture'}</a>
        </div>
      </div>
      <nav className="profile-jump" aria-label="On this page">
        <a href="#details">Details</a>
        <a href="#travel">Travel and accommodations</a>
        <a href="#pictures">Pictures</a>
        <a href="#documents">Documents</a>
        <a href="#sent">Media you’ve sent</a>
      </nav>
      <p className="muted talent-show__when">
        To change your name or show, ask production. Your login email and password are under{' '}
        <Link to="/account">Account</Link>.
      </p>
    </div>
  )
}

function DetailsForm({ profile }: { profile: PortalProfile }) {
  const [text, setText] = useState(
    () => Object.fromEntries(TEXT_FIELDS.map((name) => [name, profile[name]])) as Record<TextField, string>,
  )
  const [lists, setLists] = useState<Record<ListField, Row[]>>(() => ({
    links: profile.links,
    emergency_contacts: profile.emergency_contacts,
    representation: profile.representation,
  }))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<'changed' | 'saved' | null>(null)

  const change = (name: TextField, value: string) => {
    setText({ ...text, [name]: value })
    setStatus('changed')
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setErrors({})
    const filled = Object.fromEntries(LIST_FIELDS.map((name) => [name, filledRows(lists[name])]))
    try {
      const saved = await api<PortalProfile>('/talent-portal/profile/', {
        method: 'PATCH',
        body: JSON.stringify({ ...text, ...filled }),
      })
      setText(Object.fromEntries(TEXT_FIELDS.map((name) => [name, saved[name]])) as Record<TextField, string>)
      setLists({
        links: saved.links,
        emergency_contacts: saved.emergency_contacts,
        representation: saved.representation,
      })
      setStatus('saved')
    } catch (err) {
      const fields = fieldErrors(err)
      setErrors(
        Object.keys(fields).length
          ? { ...fields, form: 'Nothing was saved yet. Please fix what’s marked in red.' }
          : { form: err instanceof ApiError ? err.message : 'Couldn’t save. Please try again.' },
      )
    } finally {
      setSaving(false)
    }
  }

  const input = (name: TextField, label: string, props: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="form__field">
      <span>{label}</span>
      <input
        value={text[name]}
        onChange={(event) => change(name, event.target.value)}
        aria-invalid={!!errors[name]}
        {...props}
      />
      {errors[name] && <small className="form__field-error">{errors[name]}</small>}
    </label>
  )
  const area = (name: TextField, label: string, placeholder: string, rows = 2) => (
    <label className="form__field">
      <span>{label}</span>
      <textarea
        rows={rows}
        value={text[name]}
        placeholder={placeholder}
        onChange={(event) => change(name, event.target.value)}
        aria-invalid={!!errors[name]}
      />
      {errors[name] && <small className="form__field-error">{errors[name]}</small>}
    </label>
  )
  const list = (name: ListField) => ({
    rows: lists[name],
    error: errors[name],
    onChange: (rows: Row[]) => {
      setLists({ ...lists, [name]: rows })
      setStatus('changed')
    },
  })

  return (
    <form id="details" className="tile form profile-details" onSubmit={save} noValidate>
      <fieldset className="form__fieldset">
        <legend>About you</legend>
        {area('bio', 'Bio', 'A paragraph about you', 5)}
        <div className="form__grid">
          <label className="form__field">
            <span>Main social platform</span>
            <select value={text.platform} onChange={(event) => change('platform', event.target.value)}>
              <option value="">Not set</option>
              {INFLUENCER_PLATFORMS.map((platform) => (
                <option key={platform.value} value={platform.value}>
                  {platform.label}
                </option>
              ))}
            </select>
          </label>
          {input('handle', 'Handle', { placeholder: '@handle', maxLength: 100 })}
        </div>
      </fieldset>
      <RowsEditor
        legend="Social media and other links"
        hint="K-Net staff can see these."
        noun="link"
        fields={LINK_FIELDS}
        {...list('links')}
      />
      <fieldset className="form__fieldset">
        <legend>Contact</legend>
        <div className="form__grid">
          {input('phone', 'Phone', { type: 'tel', autoComplete: 'tel', maxLength: 30 })}
          {input('email', 'Contact email', { type: 'email', autoComplete: 'email' })}
          <div className="form__span">
            {input('address', 'Address', { autoComplete: 'street-address', maxLength: 255 })}
          </div>
        </div>
      </fieldset>
      <RowsEditor
        legend="Emergency contacts"
        hint="Only directors, assistants and site managers can see these."
        noun="emergency contact"
        fields={EMERGENCY_FIELDS}
        {...list('emergency_contacts')}
      />
      <fieldset className="form__fieldset">
        <legend>Health and diet</legend>
        {area('food_allergies', 'Food allergies', 'Peanuts, shellfish, gluten… (shared with the kitchen)')}
        {area('dietary_preferences', 'Dietary preferences', 'Vegetarian, halal, no pork… (shared with the kitchen)')}
        {area('allergies', 'Other allergies', 'Medications, insects, latex, pollen…')}
        {area('disabilities', 'Disabilities and special needs', 'Anything we should plan for. Only directors, assistants and site managers see this.')}
        {area('needs', 'Other needs', 'Equipment, wardrobe…')}
      </fieldset>
      <fieldset className="form__fieldset">
        <legend>Representation (optional)</legend>
        <div className="form__grid">
          {input('agent_name', 'Main agent or contact', { maxLength: 150 })}
          {input('agent_phone', 'Phone', { type: 'tel', maxLength: 30 })}
          {input('agent_email', 'Email', { type: 'email' })}
        </div>
      </fieldset>
      <RowsEditor
        legend="More agents or agencies"
        noun="agent or agency"
        fields={REPRESENTATION_FIELDS}
        {...list('representation')}
      />
      <fieldset className="form__fieldset">
        <legend>Travel and lodging needs</legend>
        {area('travel_needs', 'Travel', 'Home airport, seat preference, travel companions…')}
        {area('lodging_needs', 'Lodging', 'Room type, accessibility, roommates…')}
      </fieldset>
      <div className="talent-save">
        {errors.form && (
          <p className="form__error" role="alert">
            {errors.form}
          </p>
        )}
        {status === 'saved' && (
          <p className="notice notice--success" role="status">
            Saved. Production can see it now.
          </p>
        )}
        <button type="submit" className="button" disabled={saving || status !== 'changed'}>
          {saving ? 'Saving…' : 'Save details'}
        </button>
      </div>
    </form>
  )
}

function Travel() {
  const travel = useFetch<TravelArrangement[]>('/talent-portal/travel/')
  // Being edited, or null to add one; undefined while closed.
  const [editing, setEditing] = useState<TravelArrangement | null | undefined>(undefined)
  const [error, setError] = useState('')
  const lodging = travel.data?.filter((item) => item.kind === 'hotel')
  const trips = travel.data?.filter((item) => item.kind !== 'hotel')

  const remove = async (item: TravelArrangement) => {
    if (!window.confirm('Remove this from your travel?')) return
    setError('')
    try {
      await api(`/talent-portal/travel/${item.id}/`, { method: 'DELETE' })
      travel.reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Couldn’t remove it.')
    }
  }
  const actions = { onEdit: setEditing, onRemove: remove }

  return (
    <section id="travel" className="tile" aria-labelledby="travel-title">
      <h2 id="travel-title" className="talent-side__title">
        Travel and accommodations
      </h2>
      {!travel.data ? (
        <p className="muted">{travel.error ? 'Couldn’t load your travel.' : 'Loading…'}</p>
      ) : (
        <>
          <h3>Lodging</h3>
          <TravelList
            travel={lodging ?? []}
            empty="No lodging booked yet. Production adds it here."
            canEdit={() => false}
            {...actions}
          />
          <div className="talent-heading profile-travel">
            <h3>Flights and other travel</h3>
            <button type="button" className="text-button" onClick={() => setEditing(null)}>
              + Add travel
            </button>
          </div>
          <TravelList travel={trips ?? []} empty="Nothing added yet." canEdit={() => true} {...actions} />
        </>
      )}
      {error && <p className="form__error">{error}</p>}
      {editing !== undefined && (
        <TravelFormDialog
          path="/talent-portal/travel/"
          forTalent
          travel={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined)
            travel.reload()
          }}
        />
      )}
    </section>
  )
}

function SentMedia() {
  const sent = useFetch<TalentMedia[]>('/talent-portal/media/')
  return (
    <section id="sent" aria-labelledby="sent-title">
      <div className="talent-heading">
        <h2 id="sent-title">Media you’ve sent</h2>
        <Link to="/talent/media">Send media</Link>
      </div>
      <MediaList
        media={sent.data}
        failed={!!sent.error}
        empty="Nothing yet."
        base="/talent-portal/media"
        onChange={sent.reload}
      />
    </section>
  )
}
