import { TalentName } from '../../components/TalentPhoto'

interface TalentPickerProps {
  legend: string
  people: { id: number; name: string; photo?: string | null }[]
  everyone: boolean
  picked: number[]
  onEveryone: (everyone: boolean) => void
  onPicked: (ids: number[]) => void
  error?: string
}

/** All talent, or people picked by name. */
export function TalentPicker({ legend, people, everyone, picked, onEveryone, onPicked, error }: TalentPickerProps) {
  return (
    <fieldset className="form__fieldset">
      <legend>{legend}</legend>
      <label className="form__check">
        <input type="radio" checked={everyone} onChange={() => onEveryone(true)} />
        <span>All talent ({people.length})</span>
      </label>
      <label className="form__check">
        <input type="radio" checked={!everyone} onChange={() => onEveryone(false)} />
        <span>Only people I pick{!everyone && picked.length > 0 ? ` (${picked.length})` : ''}</span>
      </label>
      {!everyone && (
        <div className="event-people talent-picker">
          {people.map((person) => (
            <label key={person.id} className="form__check">
              <input
                type="checkbox"
                checked={picked.includes(person.id)}
                onChange={(e) =>
                  onPicked(e.target.checked ? [...picked, person.id] : picked.filter((id) => id !== person.id))
                }
              />
              <TalentName name={person.name} photo={person.photo} size={24} />
            </label>
          ))}
        </div>
      )}
      {error && <small className="form__field-error">{error}</small>}
    </fieldset>
  )
}
