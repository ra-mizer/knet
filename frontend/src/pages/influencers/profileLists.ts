import type { Row, RowField } from '../../components/RowsEditor'

/** Drops rows nobody filled in. */
export const filledRows = (rows: Row[]) =>
  rows.filter((row) => Object.values(row).some((value) => value.trim() !== ''))

/** The lists on a talent profile, the same for talent and the crew. */
export const LINK_FIELDS: RowField[] = [
  { name: 'label', label: 'Name', placeholder: 'TikTok, website, press kit…' },
  { name: 'url', label: 'Link', placeholder: 'tiktok.com/@name' },
]
export const EMERGENCY_FIELDS: RowField[] = [
  { name: 'name', label: 'Name' },
  { name: 'relationship', label: 'Relationship', placeholder: 'Mother, partner…' },
  { name: 'phone', label: 'Phone', type: 'tel' },
  { name: 'email', label: 'Email (optional)', type: 'email' },
]
export const REPRESENTATION_FIELDS: RowField[] = [
  { name: 'name', label: 'Name' },
  { name: 'company', label: 'Agency' },
  { name: 'phone', label: 'Phone', type: 'tel' },
  { name: 'email', label: 'Email', type: 'email' },
]
