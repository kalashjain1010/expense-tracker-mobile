import { getToken, setToken } from './storage'

export const API_BASE = (
  process.env.EXPO_PUBLIC_API_BASE ||
  'https://trackexpense.vercel.app'
).replace(/\/$/, '')

export function mobileLoginUrl() {
  return `${API_BASE}/auth/google/mobile`
}

export class ApiError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message)
    this.status = status
    this.code = code
  }
}

export const isOfflineError = (e) => e?.code === 'OFFLINE'
export const isSessionExpiredError = (e) => e?.code === 'SESSION_EXPIRED'

async function api(path, options = {}) {
  const token = await getToken()
  let res
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    })
  } catch {
    throw new ApiError("Can't reach the server. Check your internet connection and try again.", {
      code: 'OFFLINE',
    })
  }
  const json = await res.json().catch(() => ({ ok: false, error: 'Bad response' }))
  if (res.status === 401) {
    await setToken(null)
    throw new ApiError('Your session expired. Sign in again — pending imports are kept.', {
      status: 401,
      code: 'SESSION_EXPIRED',
    })
  }
  if (!res.ok || json.ok === false) {
    throw new Error(json.error || `Request failed (${res.status})`)
  }
  return json.data
}

export async function fetchMe() {
  return api('/api/me')
}

export async function logout() {
  try {
    await api('/auth/logout', { method: 'POST' })
  } catch {
    /* ignore */
  }
  await setToken(null)
}

export async function suggestImport(payload) {
  return api('/api/expense/import-suggest', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function confirmImport(payload) {
  return api('/api/expense/import', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
