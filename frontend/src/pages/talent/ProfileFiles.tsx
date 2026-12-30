import { useState, type ChangeEvent, type FormEvent } from 'react'
import { api, ApiError, fieldErrors } from '../../api'
import { formatDateTime } from '../../format'
import { useFetch } from '../../hooks/useFetch'
import { fileSize } from './media'
import type { TalentFile } from './types'
import './talent.css'

const MAX_PICTURES = 3
const DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png,.gif,.webp,.heic,.doc,.docx,.xls,.xlsx,.csv,.txt'

const problem = (error: unknown) =>
  Object.values(fieldErrors(error))[0] ?? (error instanceof ApiError ? error.message : 'Something went wrong. Please try again.')

interface FilesProps {
  files?: TalentFile[]
  failed: boolean
  /** The API path these files come from. */
  base: string
  canDelete: boolean
  onChange: () => void
}

function useRemove(base: string, onChange: () => void) {
  const [error, setError] = useState('')
  const remove = async (file: TalentFile) => {
    const also = file.is_profile_picture ? ' It’s the profile picture, so that comes down too.' : ''
    if (!window.confirm(`Delete “${file.title || file.file_name}”?${also} This can’t be undone.`)) return
    setError('')
    try {
      await api(`${base}/${file.id}/`, { method: 'DELETE' })
      onChange()
    } catch (err) {
      setError(problem(err))
    }
  }
  return { remove, error }
}

interface PicturesProps extends FilesProps {
  /** Talent only: makes one their profile picture, or stops using it. */
  onUse?: (file: TalentFile) => void
  busy?: boolean
}

function Pictures({ files, failed, base, canDelete, onChange, onUse, busy }: PicturesProps) {
  const { remove, error } = useRemove(base, onChange)
  if (!files) return <p className="muted">{failed ? 'Couldn’t load the pictures.' : 'Loading…'}</p>
  return (
    <>
      {!files.length && <p className="muted">No pictures yet.</p>}
      <ul className="profile-pictures">
        {files.map((file) => {
          const src = `/api${base}/${file.id}/file/`
          return (
            <li key={file.id}>
              <a href={src} target="_blank" rel="noreferrer">
                <img src={src} alt={file.title || file.file_name} loading="lazy" />
              </a>
              {file.is_profile_picture && <span className="badge badge--muted">Profile picture</span>}
              <span className="media-card__actions">
                {onUse && (
                  <button type="button" className="text-button" onClick={() => onUse(file)} disabled={busy}>
                    {file.is_profile_picture ? 'Stop using' : 'Use as profile picture'}
                  </button>
                )}
                <a href={`${src}?download=1`} className="text-button">
                  Download
                </a>
                {canDelete && (
                  <button type="button" className="text-button" onClick={() => remove(file)}>
                    Delete
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {error && <p className="form__error">{error}</p>}
    </>
  )
}

function Documents({ files, failed, base, canDelete, onChange }: FilesProps) {
  const { remove, error } = useRemove(base, onChange)
  if (!files) return <p className="muted">{failed ? 'Couldn’t load the documents.' : 'Loading…'}</p>
  return (
    <>
      {!files.length && <p className="muted">No documents yet.</p>}
      <ul className="profile-documents">
        {files.map((file) => {
          const src = `/api${base}/${file.id}/file/`
          return (
            <li key={file.id}>
              <div>
                <a href={src} target="_blank" rel="noreferrer" className="contact-link">
                  <strong>{file.title || file.file_name}</strong>
                </a>
                <span className="muted media-card__meta">
                  {[file.title && file.file_name, file.size !== null && fileSize(file.size), formatDateTime(file.created_at)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {file.managers_only && <span className="badge badge--muted">Directors and assistants only</span>}
              </div>
              <span className="media-card__actions">
                <a href={`${src}?download=1`} className="text-button">
                  Download
                </a>
                {canDelete && (
                  <button type="button" className="text-button" onClick={() => remove(file)}>
                    Delete
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {error && <p className="form__error">{error}</p>}
    </>
  )
}

/** Talent's own pictures and documents, with room to add more. */
export function MyFiles({ onPhotoChange }: { onPhotoChange: () => void }) {
  const base = '/talent-portal/files'
  const files = useFetch<TalentFile[]>(`${base}/`)
  const pictures = files.data?.filter((file) => file.kind === 'picture')
  const documents = files.data?.filter((file) => file.kind === 'document')
  const [busy, setBusy] = useState(false)
  const [pictureError, setPictureError] = useState('')
  const shared = { failed: !!files.error, base, canDelete: true, onChange: files.reload }

  const choose = async (file: TalentFile) => {
    setBusy(true)
    setPictureError('')
    try {
      await api(`${base}/${file.id}/profile-picture/`, { method: file.is_profile_picture ? 'DELETE' : 'POST' })
      files.reload()
      onPhotoChange()
    } catch (err) {
      setPictureError(problem(err))
    } finally {
      setBusy(false)
    }
  }

  const addPicture = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const body = new FormData()
    body.set('kind', 'picture')
    body.set('file', file)
    setBusy(true)
    setPictureError('')
    try {
      await api(`${base}/`, { method: 'POST', body })
      files.reload()
    } catch (err) {
      setPictureError(problem(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section id="pictures" className="tile" aria-labelledby="pictures-title">
        <h2 id="pictures-title" className="talent-side__title">
          Pictures
        </h2>
        <p className="muted">Up to three, optional. JPG, PNG, GIF or WebP. Pick one as your profile picture to show it across K-Net.</p>
        <Pictures
          files={pictures}
          {...shared}
          onChange={() => {
            files.reload()
            onPhotoChange()
          }}
          onUse={choose}
          busy={busy}
        />
        {pictureError && (
          <p className="form__error" role="alert">
            {pictureError}
          </p>
        )}
        {pictures && pictures.length < MAX_PICTURES && (
          <label className={`button button--secondary${busy ? ' is-busy' : ''}`}>
            {busy ? 'Uploading…' : '+ Add picture'}
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.gif,.webp"
              className="visually-hidden"
              onChange={addPicture}
              disabled={busy}
            />
          </label>
        )}
      </section>
      <section id="documents" className="tile" aria-labelledby="documents-title">
        <h2 id="documents-title" className="talent-side__title">
          Documents for production
        </h2>
        <Documents files={documents} {...shared} />
        <DocumentForm onSaved={files.reload} />
      </section>
    </>
  )
}

function DocumentForm({ onSaved }: { onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [managersOnly, setManagersOnly] = useState(false)
  const [round, setRound] = useState(0) // Changing this empties the file box.
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!file) {
      setError('Choose a file first.')
      return
    }
    const body = new FormData()
    body.set('kind', 'document')
    body.set('file', file)
    body.set('title', title)
    body.set('managers_only', String(managersOnly))
    setBusy(true)
    setError('')
    try {
      await api('/talent-portal/files/', { method: 'POST', body })
      setFile(null)
      setTitle('')
      setManagersOnly(false)
      setRound(round + 1)
      onSaved()
    } catch (err) {
      setError(problem(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="form profile-upload" onSubmit={submit}>
      <div className="form__grid">
        <label className="form__field">
          <span>Add a document</span>
          <input
            key={round}
            type="file"
            accept={DOCUMENT_ACCEPT}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
        <label className="form__field">
          <span>Title (optional)</span>
          <input
            value={title}
            maxLength={200}
            placeholder="Contract, rider, release form…"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
      </div>
      <label className="form__check">
        <input type="checkbox" checked={managersOnly} onChange={(event) => setManagersOnly(event.target.checked)} />
        Only directors and assistants can see it (for IDs, medical or tax forms)
      </label>
      <p className="form__hint">PDF, Word, Excel, text or a photo, up to 20 MB. All K-Net staff can see it unless you tick the box.</p>
      {error && (
        <p className="form__error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="button" disabled={busy}>
        {busy ? 'Uploading…' : 'Send document'}
      </button>
    </form>
  )
}

/** On the crew's Cast/Talent profile: what this person has added. */
export function CrewFiles({ influencer, manager }: { influencer: number; manager: boolean }) {
  const base = '/talent/files'
  const files = useFetch<TalentFile[]>(`${base}/?influencer=${influencer}`)
  const shared = { failed: !!files.error, base, canDelete: manager, onChange: files.reload }
  return (
    <>
      <section className="tile profile-section profile-section--wide" aria-labelledby="crew-pictures">
        <h2 id="crew-pictures">Pictures</h2>
        <Pictures files={files.data?.filter((file) => file.kind === 'picture')} {...shared} />
      </section>
      <section className="tile profile-section profile-section--wide" aria-labelledby="crew-documents">
        <h2 id="crew-documents">Documents they’ve sent</h2>
        <Documents files={files.data?.filter((file) => file.kind === 'document')} {...shared} />
      </section>
    </>
  )
}
