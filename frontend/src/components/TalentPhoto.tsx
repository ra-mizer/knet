import type { ReactNode } from 'react'
import { initials } from '../format'

/** Cast/talent's picture, or their initials when there isn't one. */
export function TalentPhoto({ name, photo, size = 28 }: { name: string; photo?: string | null; size?: number }) {
  const style = { width: size, height: size, fontSize: size * 0.38 }
  return photo ? (
    <img src={photo} alt="" className="avatar" style={style} loading="lazy" />
  ) : (
    <span className="avatar avatar--initials" style={style} aria-hidden="true">
      {initials(name)}
    </span>
  )
}

interface TalentNameProps {
  name: string
  photo?: string | null
  size?: number
  /** Shown beside the picture in place of the plain name, such as a link. */
  children?: ReactNode
}

/** Someone's picture with their name beside it. */
export function TalentName({ name, photo, size, children }: TalentNameProps) {
  return (
    <span className="talent-name">
      <TalentPhoto name={name} photo={photo} size={size} />
      <span>{children ?? name}</span>
    </span>
  )
}
