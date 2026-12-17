import { Image } from 'expo-image'
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  ReactNode,
} from 'react'
import {
  AppState,
  useColorScheme,
  View,
  Text,
  TextInput,
  TextInputProps,
  ActivityIndicator,
  Pressable,
  ScrollView,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
  ViewStyle,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect, usePathname, Href } from 'expo-router'
import {
  ArrowLeft,
  House,
  UsersRound,
  Coffee,
  MessagesSquare,
  UserRound,
  Plus,
  LucideIcon,
} from 'lucide-react-native'
import Storage from '@react-native-async-storage/async-storage'
import {
  api,
  Preferences,
  User,
  save,
  restore,
  subscribe,
  Failure,
} from './api'

export const ink = '#1C1E1D',
  stone = '#F6F4EF',
  ivory = '#F8F6F1',
  sand = '#EFECE4',
  cool = '#EEEDE8',
  amber = '#E08A1E',
  green = '#2F5D46',
  rust = '#C4512D',
  dark = '#1F1A17',
  white = '#FFFFFF'
export const border = { borderWidth: 1.5, borderColor: ink }
export const go = (path: string) => router.push(path as Href)
export const back = () =>
  router.canGoBack() ? router.back() : router.replace('/feed' as Href)
export const ago = (date: string) => {
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 60000))
  return m < 1
    ? 'now'
    : m < 60
      ? m + 'm'
      : m < 1440
        ? Math.floor(m / 60) + 'h'
        : Math.floor(m / 1440) + 'd'
}
const defaults: Preferences = {
  theme_mode: 'SYSTEM',
  compact_mode: false,
  low_data_mode: false,
  compress_images: true,
  notify_pings: true,
  notify_dms: true,
  notify_breaks: false,
  profile_visibility: 'NETWORK',
  ping_permission: 'NETWORK',
}
const initial = {
  ...defaults,
  saved: [] as string[],
  skills: [] as string[],

  replies: [] as string[],

  room: null as null | { id: string; role: string; until: number },
}
type Prefs = typeof initial
type State = {
  user: User | null
  ready: boolean
  setUser: (u: User | null) => void
  logout: () => Promise<void>
  night: boolean
  configure: (p: Partial<Preferences>) => Promise<void>
  prefs: Prefs
  change: (p: Partial<Prefs>) => void
  notice: (msg: string) => void
  tick: number
  reload: () => void
}
const Context = createContext<State>(null!)
export const useSession = () => useContext(Context)
export function Provider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [error, setError] = useState(''),
    [attempt, retry] = useState(0)
  const [prefs, setPrefs] = useState(initial),
    [owner, setOwner] = useState(''),
    [msg, notice] = useState(''),
    [tick, setTick] = useState(0)
  const id = user?.id
  const scheme = useColorScheme()
  const night =
    prefs.theme_mode === 'DARK' ||
    (prefs.theme_mode === 'SYSTEM' && scheme === 'dark')
  const saving = useRef(false)
  async function configure(p: Partial<Preferences>) {
    if (saving.current) {
      notice('Saving your previous change')
      return
    }
    saving.current = true
    setPrefs((old) => ({ ...old, ...p }))
    try {
      await api.updatePreferences(p)
    } catch {
      setPrefs((old) => ({
        ...old,
        ...Object.fromEntries(
          Object.keys(p).map((k) => [k, prefs[k as keyof Preferences]]),
        ),
      }))
      notice('Could not save settings. Change reverted.')
    } finally {
      saving.current = false
    }
  }
  const reload = useCallback(() => setTick((x) => x + 1), [])
  useEffect(() => {
    let live = true
    restore(() => setUser(null))
      .then(async (ok) => (ok ? api.me() : null))
      .then((u) => {
        if (live) {
          setUser(u)
          setReady(true)
        }
      })
      .catch((e) => {
        if (live) {
          if (e.status === 401) setReady(true)
          else setError(e.message)
        }
      })
    return () => {
      live = false
    }
  }, [attempt])
  useEffect(() => {
    let live = true

    if (id) {
      Promise.all([
        Storage.getItem('prefs.' + id).catch(() => null),
        api.preferences().catch(() => null),
      ]).then(([raw, remote]) => {
        if (!live) return
        let cached: Partial<Prefs> = {}
        try {
          cached = JSON.parse(raw || '{}')
        } catch {
          notice('Could not read device settings')
        }
        setPrefs({ ...initial, ...cached, ...remote })
        if (!remote) notice('Using cached preferences. Check your connection.')
        setOwner(id)
      })
    }
    return () => {
      live = false
    }
  }, [id])
  useEffect(() => {
    if (id && id === owner)
      void Storage.setItem('prefs.' + id, JSON.stringify(prefs)).catch(() =>
        notice('Could not save device settings'),
      )
  }, [id, owner, prefs])
  useEffect(() => {
    if (!id) return
    const stop = subscribe((event, data) => {
      if (
        [
          'connected',
          'status.updated',
          'dm.new',
          'connection.ping',
          'break.joined',
          'break.left',
          'break.closed',
        ].includes(event)
      )
        reload()
      if (event.startsWith('break.') && prefs.notify_breaks)
        notice(
          event === 'break.closed'
            ? 'ChaiBreak ended'
            : event === 'break.joined'
              ? 'A peer joined ChaiBreak'
              : 'A peer left ChaiBreak',
        )
      if (
        (event === 'dm.new' ? prefs.notify_dms : prefs.notify_pings) &&
        data.recipient_id === id
      )
        notice(
          event === 'dm.new' ? 'New direct message' : 'New connection ping',
        )
    })
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') reload()
    })
    return () => {
      stop()
      sub.remove()
    }
  }, [id, prefs.notify_dms, prefs.notify_pings, prefs.notify_breaks, reload])
  useEffect(() => {
    if (msg) {
      const t = setTimeout(() => notice(''), 4000)
      return () => clearTimeout(t)
    }
  }, [msg])
  if (error)
    return (
      <SafeAreaView
        style={{
          flex: 1,
          justifyContent: 'center',
          padding: 24,
          gap: 16,
          backgroundColor: stone,
        }}
      >
        <T>{error}</T>
        <Btn
          label="Retry"
          on={() => {
            setError('')
            retry((x) => x + 1)
          }}
        />
        <Btn
          label="Clear local session"
          on={async () => {
            await save(null)
            setError('')
            setReady(true)
          }}
        />
      </SafeAreaView>
    )
  if (!ready || (id && id !== owner))
    return (
      <ActivityIndicator
        style={{ flex: 1, backgroundColor: stone }}
        color={green}
      />
    )
  return (
    <Context.Provider
      value={{
        user,
        night,
        configure,
        ready,
        setUser,
        logout: async () => {
          await save(null)
          setOwner('')
          setUser(null)
        },
        prefs,
        change: (p) => setPrefs((old) => ({ ...old, ...p })),
        notice,
        tick,
        reload,
      }}
    >
      <React.Fragment key={id || 'guest'}>{children}</React.Fragment>
      {!!msg && (
        <Pressable
          onPress={() => notice('')}
          style={{
            position: 'absolute',
            left: 20,
            right: 20,
            bottom: 92,
            backgroundColor: ink,
            padding: 16,
            borderRadius: 12,
          }}
        >
          <T color={white}>{msg}</T>
        </Pressable>
      )}
    </Context.Provider>
  )
}
export function useLoad<T>(load: () => Promise<T>, key = '', interval = 0) {
  const { tick } = useSession()
  const latest = useRef(load)
  useEffect(() => {
    latest.current = load
  })
  const [result, set] = useState<{
    generation?: number
    key: string
    data?: T
    error?: string
  }>({
    key,
  })
  const [n, bump] = useState(0)
  const reload = useCallback(() => bump((x) => x + 1), [])
  useFocusEffect(
    useCallback(() => {
      let active = true
      const run = async () => {
        try {
          const data = await latest.current()
          if (active) set({ key, data, generation: tick + n })
        } catch (e) {
          if (active)
            set({ key, generation: tick + n, error: (e as Error).message })
        }
      }
      void run()
      const timer = interval ? setInterval(run, interval) : undefined
      return () => {
        active = false
        clearInterval(timer)
      }
    }, [key, tick, n, interval]),
  )
  const { data, error } =
    result.key === key ? result : { data: undefined, error: undefined }
  const state = error ? (
    <Card>
      <T color={rust}>{error}</T>
      <Btn label="Try again" on={reload} />
    </Card>
  ) : data === undefined ? (
    <ActivityIndicator color={amber} style={{ margin: 30 }} />
  ) : null
  return { data, state, reload }
}
const Accent = createContext(false)
export function usePalette() {
  const night = useSession()?.night
  return {
    night,
    fg: night ? ivory : ink,
    edge: night ? sand : ink,
    paper: night ? dark : stone,
    card: night ? ink : white,
    bar: night ? ink : ivory,
    surface: (bg: string) =>
      night && [white, sand, cool, stone, ivory].includes(bg)
        ? bg === white
          ? ink
          : dark
        : bg,
  }
}
export function T({
  children,
  size = 15,
  b = false,
  color = ink,
  center = false,
  select = false,
  fixed = false,
}: {
  children: ReactNode
  size?: number
  b?: boolean
  color?: string
  center?: boolean
  select?: boolean
  fixed?: boolean
}) {
  const { night, fg } = usePalette()
  const accent = useContext(Accent)
  return (
    <Text
      selectable={select}
      style={{
        color:
          fixed || accent
            ? color
            : color === ink
              ? fg
              : night && [green, rust].includes(color)
                ? amber
                : color,
        fontSize: size,
        fontWeight: b ? '700' : '400',
        lineHeight: Math.ceil(size * 1.34),
        letterSpacing: size > 21 ? -0.7 : 0,
        textAlign: center ? 'center' : 'left',
        fontVariant: ['tabular-nums'],
      }}
    >
      {children}
    </Text>
  )
}
export function Row({
  children,
  wrap = false,
  style,
}: {
  children: ReactNode
  wrap?: boolean
  style?: ViewStyle
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 9,
        alignItems: 'center',
        flexWrap: wrap ? 'wrap' : 'nowrap',
        ...style,
      }}
    >
      {children}
    </View>
  )
}
export function Box({ children }: { children?: ReactNode }) {
  return <View style={{ flex: 1, gap: 4 }}>{children}</View>
}
export function Card({
  children,
  bg = white,
  style,
}: {
  children: ReactNode
  bg?: string
  style?: ViewStyle
}) {
  const palette = usePalette()
  const compact = useSession()?.prefs.compact_mode
  return (
    <Accent.Provider value={bg === amber}>
      <View
        style={{
          ...border,
          borderColor: palette.edge,
          borderRadius: 16,
          padding: compact ? 10 : 15,
          gap: compact ? 7 : 12,
          backgroundColor: palette.surface(bg),
          ...style,
        }}
      >
        {children}
      </View>
    </Accent.Provider>
  )
}
// Share concurrent reads when several feed rows show the same avatar.
const pendingImages = new Map<string, Promise<{ uri: string }>>()
export function usePhoto(url?: string | null) {
  const { user } = useSession()
  const [attempt, bump] = useState(0)
  const [loaded, set] = useState<{
    key: string
    uri?: string
    error?: boolean
  }>()
  const key = user?.id + ':' + url + ':' + attempt
  useEffect(() => {
    if (!url) return
    let live = true
    let job = pendingImages.get(key)
    if (!job) {
      job = api.image(url).finally(() => pendingImages.delete(key))
      pendingImages.set(key, job)
    }
    job
      .then(({ uri }) => {
        if (live) set({ key, uri })
      })
      .catch(() => {
        if (live) set({ key, error: true })
      })
    return () => {
      live = false
    }
  }, [url, key])
  return {
    ...(loaded?.key === key ? loaded : {}),
    retry: () => bump((n) => n + 1),
  }
}
export function Avatar({
  name,
  bg = sand,
  url,
  preview,
  size = 42,
}: {
  name: string
  bg?: string
  url?: string | null
  preview?: string
  size?: number
}) {
  const palette = usePalette()
  const { uri } = usePhoto(preview ? null : url)
  const src = preview || uri
  const [failed, fail] = useState<string>()
  return (
    <View
      style={{
        ...border,
        borderColor: palette.edge,
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bg,
      }}
    >
      {src && src !== failed ? (
        <Image
          accessibilityLabel={name + ' profile photo'}
          source={{ uri: src }}
          cachePolicy="none"
          onError={() => fail(src)}
          contentFit="cover"
          style={{ width: '100%', height: '100%' }}
        />
      ) : (
        <T fixed b color={bg === green ? white : ink}>
          {name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((s) => s[0])
            .join('')
            .toUpperCase() || 'SU'}
        </T>
      )}
    </View>
  )
}
export function Badge({ role }: { role: string }) {
  return (
    <View
      style={{
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: role === 'STUDENT' ? green : amber,
      }}
    >
      <T fixed size={10} b color={role === 'STUDENT' ? white : ink}>
        {role === 'STUDENT' ? 'STUDENT' : 'PRO'}
      </T>
    </View>
  )
}
export function Btn({
  label,
  on,
  bg = white,
  icon: Icon,
  small = false,
  disabled = false,
  hint,
}: {
  label?: string
  on: () => unknown
  bg?: string
  icon?: LucideIcon
  small?: boolean
  disabled?: boolean
  hint?: string
}) {
  const [busy, set] = useState(false)
  const ctx = useSession()
  const palette = usePalette()
  const color = [green, ink, rust, dark].includes(palette.surface(bg))
    ? white
    : ink
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint || label}
      hitSlop={4}
      disabled={busy || disabled}
      onPress={async () => {
        set(true)
        try {
          await on()
        } catch (e) {
          if (ctx) ctx.notice((e as Error).message)
          else console.warn((e as Error).message)
        } finally {
          set(false)
        }
      }}
      style={({ pressed }) => ({
        ...border,
        borderColor: palette.edge,
        borderRadius: small ? 20 : 11,
        paddingHorizontal: small ? 10 : 13,
        minHeight: small ? 34 : 45,
        backgroundColor: palette.surface(bg),
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        justifyContent: 'center',
        opacity: disabled ? 0.48 : pressed ? 0.7 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        Icon && <Icon size={small ? 16 : 19} color={color} strokeWidth={1.8} />
      )}
      {!!label && (
        <T fixed size={small ? 12 : 15} color={color} b>
          {label}
        </T>
      )}
    </Pressable>
  )
}
export function Field({
  title,
  value,
  on,
  ...props
}: TextInputProps & { title?: string; on: (s: string) => void }) {
  const palette = usePalette()
  return (
    <View style={{ gap: 6 }}>
      {title && (
        <T size={13} b>
          {title}
        </T>
      )}
      <TextInput
        autoCapitalize="none"
        placeholderTextColor={palette.night ? sand : green}
        keyboardAppearance={palette.night ? 'dark' : 'light'}
        selectionColor={amber}
        {...props}
        value={value}
        onChangeText={on}
        style={{
          ...border,
          borderColor: palette.edge,
          backgroundColor: palette.card,
          padding: 12,
          borderRadius: 11,
          color: palette.fg,
          fontSize: 16,
          minHeight: props.multiline ? 100 : 46,
          textAlignVertical: props.multiline ? 'top' : 'center',
        }}
      />
    </View>
  )
}
export function Tabs({
  items,
  value,
  on,
}: {
  items: string[]
  value: string
  on: (s: string) => void
}) {
  const palette = usePalette()
  return (
    <Row
      style={{
        gap: 2,
        backgroundColor: palette.surface(cool),
        ...border,
        borderColor: palette.edge,
        padding: 3,
        borderRadius: 12,
      }}
    >
      {items.map((x) => (
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: value === x }}
          key={x}
          onPress={() => on(x)}
          style={{
            flex: 1,
            paddingVertical: 10,
            backgroundColor: value === x ? amber : palette.surface(cool),
            borderRadius: 8,
          }}
        >
          <T fixed={value === x} center size={12} b>
            {x}
          </T>
        </Pressable>
      ))}
    </Row>
  )
}
export function Chips({
  items,
  value,
  on,
}: {
  items: string[]
  value: string
  on: (s: string) => void
}) {
  return (
    <Row wrap>
      {items.map((x) => (
        <Btn
          key={x}
          small
          label={x}
          bg={x === value ? amber : white}
          on={() => on(x)}
        />
      ))}
    </Row>
  )
}
export function Empty({ text }: { text: string }) {
  return (
    <Card bg={sand}>
      <T center size={14}>
        {text}
      </T>
    </Card>
  )
}
const links: [string, string, LucideIcon][] = [
  ['feed', 'Home', House],
  ['circles', 'Circles', UsersRound],
  ['breaks', 'ChaiBreak', Coffee],
  ['chats', 'Chats', MessagesSquare],
  ['profile', 'Profile', UserRound],
]
export function Page({
  title,
  children,
  right,
  footer,
  night = false,
  detail = false,
  plain = false,
  refresh,
  end = false,
}: {
  title: string
  children: ReactNode
  right?: ReactNode
  footer?: ReactNode
  night?: boolean
  detail?: boolean
  plain?: boolean
  refresh?: () => void
  end?: boolean
}) {
  const path = usePathname().split('/')[1] || 'feed',
    scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const palette = usePalette()
  const bg = night ? dark : palette.paper,
    fg = night ? white : palette.fg
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, width: '100%', maxWidth: 680, alignSelf: 'center' }}
      >
        <Row style={{ padding: 16, borderBottomWidth: 1.5, borderColor: fg }}>
          {detail && <Btn small icon={ArrowLeft} hint="Back" on={back} />}
          <Box>
            <T size={detail ? 21 : 26} color={fg} b>
              {title}
            </T>
          </Box>
          {right}
        </Row>
        <ScrollView
          ref={scroll}
          onContentSizeChange={() => {
            if (end) scroll.current?.scrollToEnd()
          }}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            refresh ? (
              <RefreshControl
                refreshing={false}
                onRefresh={refresh}
                tintColor={amber}
              />
            ) : undefined
          }
          contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 30 }}
        >
          {children}
        </ScrollView>
        {footer && (
          <View
            style={{
              padding: 12,
              gap: 8,
              borderTopWidth: 1.5,
              borderColor: fg,
              backgroundColor: night ? dark : palette.bar,
            }}
          >
            {footer}
          </View>
        )}
        {!plain && !detail && (
          <Row
            style={{
              paddingVertical: 10,
              gap: 0,
              borderTopWidth: 1.5,
              borderColor: palette.edge,
              backgroundColor: palette.bar,
            }}
          >
            {links.map(([id, name, Icon]) => (
              <Pressable
                key={id}
                accessibilityRole="tab"
                accessibilityState={{ selected: path === id }}
                accessibilityLabel={name}
                onPress={() => router.navigate(('/' + id) as Href)}
                style={{ flex: 1, alignItems: 'center', gap: 4 }}
              >
                <View
                  style={{
                    paddingVertical: 3,
                    paddingHorizontal: 12,
                    borderRadius: 16,
                    backgroundColor: path === id ? amber : palette.bar,
                  }}
                >
                  <Icon
                    size={22}
                    color={path === id ? ink : palette.fg}
                    strokeWidth={1.8}
                  />
                </View>
                <T size={11} b={path === id}>
                  {name}
                </T>
              </Pressable>
            ))}
          </Row>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
export function Create() {
  return (
    <Btn small bg={amber} icon={Plus} label="Post" on={() => go('/create')} />
  )
}
export async function ping(id: string, note?: string) {
  try {
    await api.ping(id, note?.slice(0, 160) || undefined)
  } catch (e) {
    if (!(e instanceof Failure && e.status === 409)) throw e
  }
  go('/chats/' + id)
}
