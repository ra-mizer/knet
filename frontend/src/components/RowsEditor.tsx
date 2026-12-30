export interface RowField {
  name: string
  label: string
  type?: string
  placeholder?: string
}

export type Row = Record<string, string>

interface RowsEditorProps {
  legend: string
  hint?: string
  /** What one row is called, e.g. "link", for its buttons. */
  noun: string
  fields: RowField[]
  rows: Row[]
  onChange: (rows: Row[]) => void
  error?: string
}

const MAX_ROWS = 10

/** A short list edited in place, such as links or emergency contacts. */
export function RowsEditor({ legend, hint, noun, fields, rows, onChange, error }: RowsEditorProps) {
  const blank = Object.fromEntries(fields.map((field) => [field.name, '']))
  return (
    <fieldset className="form__fieldset rows-editor">
      <legend>{legend}</legend>
      {hint && <p className="form__hint">{hint}</p>}
      {rows.map((row, index) => (
        <div key={index} className="rows-editor__row">
          {fields.map((field) => (
            <label key={field.name} className="form__field">
              <span>{field.label}</span>
              <input
                type={field.type ?? 'text'}
                value={row[field.name] ?? ''}
                placeholder={field.placeholder}
                autoComplete="off"
                onChange={(event) =>
                  onChange(rows.map((r, i) => (i === index ? { ...r, [field.name]: event.target.value } : r)))
                }
              />
            </label>
          ))}
          <button
            type="button"
            className="icon-button"
            aria-label={`Remove ${noun} ${index + 1}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            ×
          </button>
        </div>
      ))}
      {error && (
        <small className="form__field-error" role="alert">
          {error}
        </small>
      )}
      {rows.length < MAX_ROWS && (
        <button type="button" className="text-button" onClick={() => onChange([...rows, blank])}>
          + Add {noun}
        </button>
      )}
    </fieldset>
  )
}
