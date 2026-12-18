import { Platform } from 'react-native'
import { fetch } from 'expo/fetch'
import * as Secure from 'expo-secure-store'
import Constants from 'expo-constants'
import { isDevice } from 'expo-device'

function apiOrigin() {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim()
  // In Expo Go, localhost points at the phone. Use Metro's LAN host instead.
  if (__DEV__ && Platform.OS !== 'web' && isDevice) {
    const host = Constants.expoConfig?.hostUri?.split(':')[0]
    const local =
      !configured ||
      /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2):3000\/?$/.test(configured)
    if (
      local &&
      host &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host) &&
      /^\d+(\.\d+){3}$/.test(host)
    ) {
      return 'http://' + host + ':3000'
    }
  }
  return (
    configured ||
    (Platform.OS === 'android'
      ? 'http://10.0.2.2:3000'
      : 'http://localhost:3000')
  )
}

const base = apiOrigin().replace(/\/+$/, '') + '/api/'
if (!__DEV__ && !base.startsWith('https://')) {
  throw new Error('Set EXPO_PUBLIC_API_URL to an HTTPS endpoint for release builds.')
}
export type Role = 'STUDENT' | 'EMPLOYEE'
export type User = {
  avatar_url: string | null
  id: string
  display_name: string
  handle: string
  role_type: Role
  role_badge: string | null
  track: string | null
  bio: string | null
  email: string
  vouch_quota: number
  vouched_by: string | null
}
type Tokens = { access_token: string; refresh_token: string }
type Login = Tokens & { user: User }
type Item = { id: string; created_at: string }
export type Reply = Item & {
  parent_reply_id: string | null
  author_id: string
  body: string
  post_id: string
}
export type Post = Item & {
  avatar_url: string | null
  image_url: string | null
  handle: string
  display_name: string
  role_type: Role
  author_id: string
  circle_id: string | null
  body: string
  tag: string | null
  poll_question: string | null
  poll_closes_at: string
  my_vote: string | null
  poll_options: { id: string; label: string; vote_count: number }[]
  upvoted: boolean
  upvote_count: number
  reply_count: number
  repost_of_id: string | null
}
export type Circle = {
  id: string
  slug: string
  name: string
  description: string
  joined: boolean
}
export type Peer = Item & {
  avatar_url: string | null
  peer_id: string
  display_name: string
  handle: string
  context_note: string | null
}
export type Room = Item & {
  topic: string
  host_id: string
  max_participants: number
  participant_count: number
  remaining_seconds: number
  expires_at: string
}
type Status = {
  user_id: string
  display_name: string
  mode: string
  label: string
  expires_at: string
}
type Application = {
  applicant_name: string
  applicant_email: string
  role_type: Role
  track: string
  profile_link: string
  note?: string
}
type Body = Record<string, unknown>
const key = 'syncup.tokens'
let tokens: Tokens | null = null
let refresh: Promise<void> | undefined
let expired = () => {}
let writes = Promise.resolve()
export function save(value: Tokens | null) {
  tokens = value
  const data = value
    ? JSON.stringify({
        access_token: value.access_token,
        refresh_token: value.refresh_token,
      })
    : null
  writes = writes
    .catch(() => {})
    .then(async () => {
      if (Platform.OS === 'web') {
        sessionStorage.removeItem(key)
      } else if (data) await Secure.setItemAsync(key, data)
      else await Secure.deleteItemAsync(key)
    })
  return writes
}
export async function restore(onExpired: () => void) {
  expired = onExpired
  const data =
    Platform.OS === 'web'
      ? (sessionStorage.removeItem(key), null)
      : await Secure.getItemAsync(key)
  tokens = data ? JSON.parse(data) : null
  return !!tokens
}
export class Failure extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}
async function request<T>(
  path: string,
  method = 'GET',
  body?: Body,
  signal?: AbortSignal,
  retry = true,
): Promise<T> {
  const current = tokens,
    auth = !path.startsWith('auth/') && path !== 'vouch/request'
  const controller = new AbortController()
  const timeout = signal
    ? undefined
    : setTimeout(
        () => controller.abort(),
        path === 'uploads/image' ? 60000 : 15000,
      )
  let res
  try {
    res = await fetch(base + path, {
      method,
      signal: signal ?? controller.signal,
      headers: {
        Accept: signal ? 'text/event-stream' : 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(auth && current
          ? { Authorization: 'Bearer ' + current.access_token }
          : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Failure(
      'Cannot reach SyncUp. Check your connection and API address.',
      0,
    )
  } finally {
    clearTimeout(timeout)
  }
  if (signal && res.ok) return res as T
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.ok) {
    console.warn(
      'SyncUp',
      method,
      path.split('?')[0],
      res.status,
      res.headers.get('x-request-id'),
    )
    if (auth && res.status === 401 && current) {
      if (retry && tokens?.refresh_token === current.refresh_token) {
        if (current === tokens) {
          refresh ??= request<{ access_token: string }>(
            'auth/refresh',
            'POST',
            { refresh_token: current.refresh_token },
          )
            .then(async (data) => {
              if (current === tokens)
                await save({ ...current, access_token: data.access_token })
            })
            .catch(async (e) => {
              if ([400, 401].includes(e.status) && current === tokens) {
                expired()
                await save(null)
              }
              throw e
            })
            .finally(() => {
              refresh = undefined
            })
          await refresh
        }
        if (tokens?.refresh_token === current.refresh_token)
          return request<T>(path, method, body, signal, false)
      } else if (current === tokens) {
        expired()
        await save(null)
      }
    }
    throw new Failure(
      json?.error?.message || 'Unexpected server response',
      res.status,
    )
  }
  return json.data
}
const get = <T>(p: string) => request<T>(p)
const post = <T>(p: string, b: Body = {}) => request<T>(p, 'POST', b)
export const secureEndpoint = base.startsWith('https://')
export type Activity = Item & {
  kind: 'like' | 'comment' | 'reply' | 'repost' | 'ping' | 'accepted' | 'dm' | 'circle' | 'break' | 'invite'
  display_name: string
  avatar_url: string | null
  target: string
  unread: boolean
  total: number
}
export type Preferences = {
  notify_posts: boolean
  notify_circles: boolean
  notify_invites: boolean
  theme_mode: 'LIGHT' | 'DARK' | 'SYSTEM'
  compact_mode: boolean
  low_data_mode: boolean
  compress_images: boolean
  notify_pings: boolean
  notify_dms: boolean
  notify_breaks: boolean
  profile_visibility: 'NETWORK' | 'CONNECTIONS'
  ping_permission: 'NETWORK' | 'SAME_ROLE' | 'SAME_TRACK' | 'NOBODY'
}
const remove = (path: string) => request(path, 'DELETE')
export const api = {
  inbox: (limit = 40) => get<{unread:number; items:Activity[]}>('notifications?limit='+limit),
  readActivity: (input: {id:string} | {all:true}) => post('notifications/read',input),
  pushDevice: (token:string,enabled:boolean) => post('notifications/device',{token,enabled}),
  preferences: () => get<Preferences>('users/me/preferences'),
  updatePreferences: (p: Partial<Preferences>) =>
    request<Preferences>('users/me/preferences', 'PATCH', p),
  publicProfile: (id: string) =>
    get<Omit<User, 'email' | 'vouch_quota' | 'vouched_by'>>('users/' + id),
  invites: () =>
    get<{
      vouch_quota: number
      invites: { invite_code: string; expires_at: string }[]
    }>('users/me/invites'),
  invite: () => post('users/me/invites'),
  blocks: () =>
    get<{ id: string; display_name: string; handle: string }[]>(
      'safety/blocks',
    ),
  deactivate: (password: string) =>
    request('users/me', 'DELETE', { confirm: 'DEACTIVATE', password }),
  deletePost: (id: string) => remove('posts/' + id),
  editPost: (id: string, body: string) =>
    request<Post>('posts/' + id, 'PATCH', { body }),
  deleteReply: (post: string, id: string) =>
    remove('posts/' + post + '/replies/' + id),
  deleteItem: (slug: string, id: string) =>
    remove('circles/' + slug + '/board/' + id),
  hideMessage: (id: string) => remove('messages/' + id),
  end: (id: string) => remove('breaks/' + id),
  disconnect: (id: string) => remove('connections/pings/' + id),
  login: (identifier: string, password: string) =>
    post<Login>('auth/login', { identifier, password }),
  requestReset: (email: string) =>
    post<{ accepted: boolean }>('auth/reset/request', { email }),
  resetPassword: (email: string, code: string, password: string) =>
    post<{ changed: boolean }>('auth/reset/confirm', { email, code, password }),
  sendCode: (email: string) => post<{ sent: boolean }>('auth/otp/send', { email }),
  verifyCode: (email: string, code: string) =>
    post<{ ticket: string }>('auth/otp/verify', { email, code }),
  register: (data: {
    email: string
    password: string
    handle: string
    display_name: string
    role_type: Role
  } & ({ invite_code: string } | { ticket: string })) => post<Login>('auth/register', data),
  apply: (data: Application) => post<Item>('vouch/request', data),
  requests: () => get<(Omit<Application, 'applicant_email'> & Item)[]>('vouch/requests'),
  approve: (id: string) =>
    post<{ invite_code: string }>('vouch/requests/' + id + '/approve'),
  me: () => get<User>('users/me'),
  edit: (
    data: Partial<
      Pick<
        User,
        | 'display_name'
        | 'role_type'
        | 'track'
        | 'role_badge'
        | 'bio'
        | 'avatar_url'
      >
    >,
  ) => request<User>('users/me', 'PATCH', data),
  posts: (tab = 'for_you', offset = 0, limit = 100) =>
    get<Post[]>('posts?tab=' + tab + '&limit=' + limit + '&offset=' + offset),
  detail: (id: string) => get<Post & { replies: Reply[] }>('posts/' + id),
  upload: (base64: string) =>
    post<{ url: string }>('uploads/image', { mime_type: 'image/jpeg', base64 }),
  image: (url: string) =>
    get<{ uri: string }>(url.slice('/api/'.length) + '?format=json'),
  publish: (body: {
    image_url?: string
    body?: string
    tag?: string
    circle_id?: string
    repost_of_id?: string
    poll_options?: string[]
    poll_question?: string
    duration_hours?: number
  }) => post<Post>('posts', body),
  vote: (id: string, option_id: string) =>
    post<Post>('posts/' + id + '/vote', { option_id }),
  upvote: (id: string) => post('posts/' + id + '/upvote'),
  reply: (id: string, body: string, parent_reply_id?: string) =>
    post<Reply>('posts/' + id + '/replies', { body, parent_reply_id }),
  circles: (q = '') =>
    get<Circle[]>(
      'circles' + (q.trim() ? '?q=' + encodeURIComponent(q.trim()) : ''),
    ),
  circle: (name: string, slug: string, description?: string) =>
    post<Circle>('circles', { name, slug, description }),
  membership: (c: Circle) =>
    post('circles/' + c.slug + (c.joined ? '/leave' : '/join')),
  board: (slug: string) =>
    get<
      (Item & {
        author_id: string
        kind: string
        content: string
        expires_at: string
      })[]
    >('circles/' + slug + '/board'),
  pin: (slug: string, kind: string, content: string) =>
    post('circles/' + slug + '/board', { kind, content }),
  rooms: () => get<Room[]>('breaks'),
  start: (topic: string) => post<Room>('breaks', { topic }),
  join: (id: string, role: string) =>
    post('breaks/' + id + '/join?role=' + role),
  leave: (id: string) => post('breaks/' + id + '/leave'),
  statuses: () => get<Status[]>('status'),
  check: (mode: string, label: string) =>
    request<Status>('status/me', 'PUT', { mode, label }),
  clear: () => request('status/me', 'DELETE'),
  peers: () =>
    get<{ incoming: Peer[]; outgoing: Peer[]; accepted: Peer[] }>(
      'connections',
    ),
  ping: (recipient_id: string, context_note?: string) =>
    post<Peer>('connections/ping', { recipient_id, context_note }),
  respond: (id: string, status: 'ACCEPTED' | 'IGNORED') =>
    request('connections/pings/' + id, 'PATCH', { status }),
  messages: (id: string) =>
    get<(Item & { sender_id: string; body: string })[]>('messages/' + id),
  send: (id: string, body: string) => post('messages/' + id, { body }),
  block: (id: string, remove = false) =>
    request('safety/block/' + id, remove ? 'DELETE' : 'POST'),
  report: (id: string, reason: string) =>
    post('safety/report/' + id, { reason }),
}
export function subscribe(
  update: (event: string, data: Record<string, string>) => void,
) {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout>,
    wait = 1000
  async function connect() {
    try {
      const response = await request<Awaited<ReturnType<typeof fetch>>>(
        'events',
        'GET',
        undefined,
        abort.signal,
      )
      const reader = response.body?.getReader()
      if (!reader) throw Error()
      wait = 1000
      update('connected', {})
      let buffer = ''
      const decoder = new TextDecoder()
      while (!abort.signal.aborted) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const frames = buffer.split(/\r?\n\r?\n/)
        buffer = frames.pop() || ''
        for (const frame of frames) {
          const event = frame.match(/^event: (.+)$/m)?.[1],
            payload = frame.match(/^data: (.+)$/m)?.[1]
          if (event && payload && !abort.signal.aborted)
            update(event, JSON.parse(payload).data)
        }
      }
    } catch {
      /* Reconnect and refetch after a dropped stream. */
    }
    if (!abort.signal.aborted) {
      timer = setTimeout(connect, wait)
      wait = Math.min(wait * 2, 30000)
    }
  }
  void connect()
  return () => {
    abort.abort()
    clearTimeout(timer)
  }
}
