import { formatDateTime } from '../../format'
import type { TravelArrangement } from '../../types'
import './influencers.css'

interface TravelListProps {
  travel: TravelArrangement[]
  empty: string
  canEdit: (travel: TravelArrangement) => boolean
  onEdit: (travel: TravelArrangement) => void
  onRemove: (travel: TravelArrangement) => void
}

/** Flights, lodging and other bookings, for the crew and for talent themselves. */
export function TravelList({ travel: all, empty, canEdit, onEdit, onRemove }: TravelListProps) {
  if (!all.length) return <p className="muted">{empty}</p>
  return (
    <ul className="travel-list">
      {all.map((travel) => (
        <li key={travel.id} className="travel-item">
          <div className="travel-item__head">
            <span className="badge badge--muted">{travel.kind_display}</span>
            <strong>{[travel.provider, travel.reference].filter(Boolean).join(' ') || travel.kind_display}</strong>
            {canEdit(travel) && (
              <span className="row-actions">
                <button type="button" className="text-button" onClick={() => onEdit(travel)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => onRemove(travel)}
                  aria-label="Remove travel arrangement"
                >
                  ×
                </button>
              </span>
            )}
          </div>
          {(travel.depart_location || travel.arrive_location) && (
            <p>
              {travel.depart_location || '?'} → {travel.arrive_location || '?'}
            </p>
          )}
          <p className="muted">
            {travel.starts_at && `${travel.kind === 'hotel' ? 'Check-in' : 'Departs'} ${formatDateTime(travel.starts_at)}`}
            {travel.starts_at && travel.ends_at && ' · '}
            {travel.ends_at && `${travel.kind === 'hotel' ? 'Check-out' : 'Arrives'} ${formatDateTime(travel.ends_at)}`}
          </p>
          {travel.confirmation && <p>Confirmation: {travel.confirmation}</p>}
          {travel.notes && <p className="muted">{travel.notes}</p>}
        </li>
      ))}
    </ul>
  )
}
