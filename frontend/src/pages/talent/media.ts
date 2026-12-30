import { api, ApiError } from '../../api'
import type { TalentMedia } from './types'

export const MEDIA_ACCEPT = '.jpg,.jpeg,.png,.gif,.webp,.heic,.mp4,.mov,.m4v,.webm,.mp3,.m4a,.wav'

export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))

/** Tries again after a dropped connection or a busy server, but not when the answer is no. */
async function persist<T>(attempt: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await attempt()
    } catch (error) {
      if (tries === 4 || (error instanceof ApiError && error.status < 500)) throw error
      await wait(tries * 1000)
    }
  }
}

/** Sends a file in pieces, so a big video survives a slow or patchy connection. */
export async function uploadMedia(
  file: File,
  details: { title: string; notes: string },
  onProgress: (fraction: number) => void,
) {
  const { id, chunk_size } = await api<{ id: number; chunk_size: number }>('/talent-portal/media/', {
    method: 'POST',
    body: JSON.stringify({ ...details, file_name: file.name, size: file.size }),
  })
  let sent = 0
  while (sent < file.size) {
    const body = new FormData()
    body.set('offset', String(sent))
    body.set('chunk', file.slice(sent, sent + chunk_size), 'chunk')
    const { received } = await persist(() =>
      api<{ received: number }>(`/talent-portal/media/${id}/chunk/`, { method: 'POST', body }),
    )
    if (received <= sent) throw new Error('The upload stopped.')
    sent = received
    onProgress(sent / file.size)
  }
}

/** Downloads a file in pieces, for the same reason, then saves it. */
export async function downloadMedia(media: TalentMedia, onProgress: (fraction: number) => void) {
  const parts: Blob[] = []
  let got = 0
  while (got < media.size) {
    const part = await persist(async () => {
      const response = await fetch(`/api/talent/media/${media.id}/file/?download=1`, {
        headers: { Range: `bytes=${got}-` },
        cache: 'no-store',
      })
      if (response.status !== 206) throw new ApiError(response.status, null)
      return response.blob()
    })
    parts.push(part)
    got += part.size
    onProgress(got / media.size)
  }
  const url = URL.createObjectURL(new Blob(parts))
  const link = document.createElement('a')
  link.href = url
  link.download = media.file_name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
