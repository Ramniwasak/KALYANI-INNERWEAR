export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

/** Every call to the server goes through here. When a login has ended, `onLoggedOut` brings the login page back. */
let loggedOut = () => {}
export const onLoggedOut = (f: () => void) => { loggedOut = f }

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = document.cookie.match(/csrftoken=([^;]+)/)?.[1] ?? ''
  let res: Response
  try {
    res = await fetch('/api/' + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-CSRFToken': token }, body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('No connection. Check the internet and try again.', 0)
  }
  const data = await res.json().catch(() => ({}))
  if (res.ok) return data as T
  if (res.status === 403 && path !== 'login') { loggedOut(); throw new ApiError('Please login again.', 403) }
  throw new ApiError(data.message || 'The server could not do it. Try again.', res.status)
}

export const why = (e: unknown) => e instanceof Error ? e.message : 'Try again.'
