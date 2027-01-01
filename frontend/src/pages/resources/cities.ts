import type { Resource } from '../../types'

/** "Sarasota" from "2 Marina Plaza, Sarasota, FL 34236", or '' if the address has no city. */
export function addressCity(address: string) {
  const city = address.match(/(?:^|,)\s*([^,\d]+),\s*[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?\s*$/)?.[1]
  return city?.trim() ?? ''
}

/** Every city that has a listing with an address there, A to Z. */
export function listCities(resources: Resource[]) {
  const cities = new Set(resources.map((resource) => addressCity(resource.address)).filter(Boolean))
  return [...cities].sort((a, b) => a.localeCompare(b))
}

/**
 * True when a listing is in the city, or its name or notes mention it: utilities and film offices
 * often have no address, or serve cities beyond their own.
 */
export function servesCity(resource: Resource, city: string, cities: string[]) {
  if (addressCity(resource.address) === city) return true
  let text = `${resource.company_name}\n${resource.notes}`.toLowerCase()
  // "Miami Beach" isn't a mention of Miami.
  for (const other of cities) {
    if (other !== city && other.includes(city)) text = text.replaceAll(other.toLowerCase(), '')
  }
  const name = city.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\b${name}\\b`).test(text)
}
