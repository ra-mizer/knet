import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, fieldErrors } from '../../api'
import { canSeeTalentMedia } from '../../auth/roles'
import { useAuth } from '../../auth/useAuth'
import { NavIcon } from '../../components/NavIcon'
import { formatDateTime } from '../../format'
import { TalentName } from '../../components/TalentPhoto'
import { useFetch } from '../../hooks/useFetch'
import { DashboardSection } from '../dashboard/DashboardSection'
import { ForbiddenPage } from '../ForbiddenPage'
import { downloadMedia, fileSize, MEDIA_ACCEPT, uploadMedia } from './media'
import { PortalPage } from './PortalPages'
import type { TalentMedia } from './types'
import './talent.css'

const problem = (error: unknown, fallback: string) =>
  Object.values(fieldErrors(error))[0] ?? (error instanceof ApiError ? error.message : fallback)

/** Talent: send photos, videos and audio to the media team, and see what's been sent. */
export function PortalMediaPage() {
  const sent = useFetch<TalentMedia[]>('/talent-portal/media/')
  return (
    <PortalPage icon="video" title="Media" subtitle="Send photos, videos and audio to the media team">
      {() => (
        <>
          <UploadForm onSent={sent.reload} />
          <section aria-labelledby="media-sent">
            <div className="talent-heading">
              <h2 id="media-sent">What you’ve sent</h2>
            </div>
            <MediaList
              media={sent.data}
              failed={!!sent.error}
              empty="Nothing yet. Your files show here once they’re sent."
              base="/talent-portal/media"
              onChange={sent.reload}
            />
          </section>
        </>
      )}
    </PortalPage>
  )
}

function UploadForm({ onSent }: { onSent: () => void }) {
  const [files, setFiles] = useState<File[]>([])
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [progress, setProgress] = useState<{ name: string; fraction: number } | null>(null)
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  // Changing this empties the file box.
  const [round, setRound] = useState(0)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!files.length) {
      setErrors(['Choose a file first.'])
      return
    }
    setErrors([])
    setMessage('')
    const failed: string[] = []
    let count = 0
    for (const file of files) {
      setProgress({ name: file.name, fraction: 0 })
      try {
        await uploadMedia(file, { title, notes }, (fraction) => setProgress({ name: file.name, fraction }))
        count += 1
        onSent()
      } catch (error) {
        failed.push(`${file.name}: ${problem(error, 'the upload stopped. Check your connection and try again.')}`)
      }
    }
    setProgress(null)
    setErrors(failed)
    if (count) setMessage(count === 1 ? 'Sent to the media team.' : `${count} files sent to the media team.`)
    setFiles([])
    setRound(round + 1)
    if (!failed.length) {
      setTitle('')
      setNotes('')
    }
  }

  return (
    <form className="tile form" onSubmit={submit}>
      <label className="form__field">
        <span>Files</span>
        <input
          key={round}
          type="file"
          multiple
          accept={MEDIA_ACCEPT}
          disabled={!!progress}
          onChange={(event) => setFiles([...(event.target.files ?? [])])}
        />
      </label>
      <p className="form__hint">Photos, videos (MP4, MOV, WebM) and audio (MP3, M4A, WAV), up to 500 MB each.</p>
      <label className="form__field">
        <span>Title (optional)</span>
        <input value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} disabled={!!progress} />
      </label>
      <label className="form__field">
        <span>Notes for the media team (optional)</span>
        <textarea
          rows={2}
          value={notes}
          maxLength={2000}
          placeholder="What it is, when it was taken, who to credit…"
          onChange={(event) => setNotes(event.target.value)}
          disabled={!!progress}
        />
      </label>
      {errors.map((error) => (
        <p key={error} className="form__error" role="alert">
          {error}
        </p>
      ))}
      {message && (
        <p className="notice notice--success" role="status">
          {message}
        </p>
      )}
      {progress && (
        <label className="media-progress">
          <span>
            Sending {progress.name}, {Math.round(progress.fraction * 100)}%. Keep this page open.
          </span>
          <progress value={progress.fraction} />
        </label>
      )}
      <div className="inline-form__actions">
        <button type="submit" className="button" disabled={!!progress}>
          {progress ? 'Sending…' : files.length > 1 ? `Send ${files.length} files` : 'Send'}
        </button>
      </div>
    </form>
  )
}

/** The media team and managers: everything talent have sent. */
export function TalentMediaPage() {
  const { user } = useAuth()
  return canSeeTalentMedia(user) ? <TeamMedia /> : <ForbiddenPage />
}

function TeamMedia() {
  const media = useFetch<TalentMedia[]>('/talent/media/')
  const [person, setPerson] = useState('')
  const [kind, setKind] = useState('')
  const [onlyNew, setOnlyNew] = useState(false)
  const all = media.data ?? []
  const people = [...new Set(all.map((item) => item.influencer_name ?? ''))].filter(Boolean).sort()
  const shown = all.filter(
    (item) =>
      (!person || item.influencer_name === person) &&
      (!kind || item.kind === kind) &&
      (!onlyNew || !item.downloaded_at),
  )
  return (
    <section className="talent">
      <div>
        <h1>
          <NavIcon name="video" />
          Talent Media
        </h1>
        <p className="subtitle">Photos, videos and audio that talent have sent in</p>
      </div>
      <div className="media-filters">
        <label className="form__field">
          <span>From</span>
          <select value={person} onChange={(event) => setPerson(event.target.value)}>
            <option value="">Everyone</option>
            {people.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label className="form__field">
          <span>Type</span>
          <select value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="">All</option>
            <option value="photo">Photos</option>
            <option value="video">Videos</option>
            <option value="audio">Audio</option>
          </select>
        </label>
        <label className="form__check">
          <input type="checkbox" checked={onlyNew} onChange={(event) => setOnlyNew(event.target.checked)} />
          Not downloaded yet
        </label>
      </div>
      <MediaList
        media={media.data && shown}
        failed={!!media.error}
        empty={all.length ? 'Nothing matches.' : 'Talent haven’t sent anything yet.'}
        base="/talent/media"
        team
        onChange={media.reload}
      />
    </section>
  )
}

/** On the crew's Cast/Talent profile: what one person has sent. */
export function TalentMediaFor({ influencer }: { influencer: number }) {
  const media = useFetch<TalentMedia[]>(`/talent/media/?influencer=${influencer}`)
  return (
    <MediaList
      media={media.data}
      failed={!!media.error}
      empty="Nothing yet."
      base="/talent/media"
      team
      onChange={media.reload}
    />
  )
}

/** On the Staff Hub, for the media team and managers. */
export function TalentMediaSection() {
  const media = useFetch<TalentMedia[]>('/talent/media/')
  const waiting = media.data?.filter((item) => !item.downloaded_at).length ?? 0
  return (
    <DashboardSection
      title="Talent Media"
      action={<Link to="/talent-media">{media.data ? `All media (${media.data.length})` : 'All media'}</Link>}
    >
      {waiting > 0 && <p>{waiting === 1 ? '1 new file' : `${waiting} new files`} to download.</p>}
      <MediaList
        media={media.data?.slice(0, 4)}
        failed={!!media.error}
        empty="Talent haven’t sent anything yet."
        base="/talent/media"
        team
        onChange={media.reload}
      />
    </DashboardSection>
  )
}

interface MediaListProps {
  media?: TalentMedia[]
  failed: boolean
  empty: string
  /** The API path these files come from. */
  base: string
  /** For the media team: who sent it, and Download. */
  team?: boolean
  onChange: () => void
}

export function MediaList({ media, failed, empty, base, team = false, onChange }: MediaListProps) {
  if (!media) return <p className="tile muted">{failed ? 'Couldn’t load the files.' : 'Loading…'}</p>
  if (!media.length) return <p className="tile muted">{empty}</p>
  return (
    <ul className="media-grid">
      {media.map((item) => (
        <MediaCard key={item.id} item={item} base={base} team={team} onChange={onChange} />
      ))}
    </ul>
  )
}

function MediaCard({ item, base, team, onChange }: { item: TalentMedia; base: string; team: boolean; onChange: () => void }) {
  const [playing, setPlaying] = useState(false)
  // Some browsers can't show iPhone HEIC photos.
  const [unshowable, setUnshowable] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')
  const src = `/api${base}/${item.id}/file/`

  const download = async () => {
    setError('')
    setProgress(0)
    try {
      await downloadMedia(item, setProgress)
      onChange()
    } catch {
      setError('The download stopped. Please try again.')
    } finally {
      setProgress(null)
    }
  }
  const remove = async () => {
    if (!window.confirm(`Delete “${item.title}”? This can’t be undone.`)) return
    try {
      await api(`${base}/${item.id}/`, { method: 'DELETE' })
      onChange()
    } catch (err) {
      setError(problem(err, 'Couldn’t delete it.'))
    }
  }

  return (
    <li className="tile media-card">
      <div className="media-card__preview">
        {item.kind === 'photo' && !unshowable ? (
          <a href={src} target="_blank" rel="noreferrer">
            <img src={src} alt={item.title} loading="lazy" onError={() => setUnshowable(true)} />
          </a>
        ) : playing && item.kind === 'video' ? (
          <video src={src} controls autoPlay playsInline />
        ) : playing && item.kind === 'audio' ? (
          <audio src={src} controls autoPlay />
        ) : item.kind === 'photo' ? (
          <span className="muted">No preview in this browser</span>
        ) : (
          <button type="button" className="button button--secondary" onClick={() => setPlaying(true)}>
            ▶ Play {item.kind}
          </button>
        )}
      </div>
      <strong className="media-card__title">{item.title}</strong>
      {team &&
        (item.influencer_name ? (
          <TalentName name={item.influencer_name} photo={item.influencer_photo} size={24} />
        ) : (
          <span>No longer on the roster</span>
        ))}
      <span className="muted media-card__meta">
        {fileSize(item.size)} · {formatDateTime(item.created_at)}
      </span>
      {item.notes && <p className="talent-text">{item.notes}</p>}
      <span className="muted media-card__meta">
        {item.downloaded_at
          ? team
            ? `Downloaded by ${item.downloaded_by_name ?? 'the media team'}`
            : 'The media team has it'
          : team
            ? 'New'
            : 'Waiting for the media team'}
      </span>
      {error && (
        <p className="form__field-error" role="alert">
          {error}
        </p>
      )}
      <span className="media-card__actions">
        {team && (
          <button type="button" className="text-button" onClick={download} disabled={progress !== null}>
            {progress === null ? 'Download' : `Downloading ${Math.round(progress * 100)}%`}
          </button>
        )}
        {(team || !item.downloaded_at) && (
          <button type="button" className="text-button" onClick={remove}>
            Delete
          </button>
        )}
      </span>
    </li>
  )
}
