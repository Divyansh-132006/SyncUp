import { enablePush, disablePush, pushAvailable, registered } from '@/lib/push'
import { useState } from 'react'
import { Linking, Switch } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Moon, Copy, ShieldCheck } from 'lucide-react-native'
import { api } from '@/lib/api'
import {
  Page,
  Row,
  Box,
  Card,
  Btn,
  T,
  Field,
  Empty,
  Chips,
  Tabs,
  useSession,
  useLoad,
  amber,
  green,
  sand,
  white,
  ink,
} from '@/lib/ui'
import { Confirm } from '@/lib/actions'

export default function Settings() {
  const { prefs, configure, user, logout, notice, night } = useSession()
  const device = useLoad(() => user ? registered(user.id) : Promise.resolve(false))
  const [show, S] = useState(false),
    [password, P] = useState(''),
    [danger, D] = useState(false)
  const { data, state, reload } = useLoad(async () => {
    const [vouches, blocked, requests] = await Promise.all([
      api.invites(),
      api.blocks(),
      show ? api.requests() : Promise.resolve([]),
    ])
    return { ...vouches, blocked, requests }
  }, String(show))
  function toggle(
    k:
      | 'compact_mode'
      | 'low_data_mode'
      | 'compress_images'
      | 'notify_posts'
      | 'notify_invites'
      | 'notify_circles'
      | 'notify_pings'
      | 'notify_dms'
      | 'notify_breaks',
    label: string,
  ) {
    return (
      <Row>
        <Box>
          <T>{label}</T>
        </Box>
        <Switch
          accessibilityLabel={label}
          trackColor={{ true: green, false: sand }}
          thumbColor={prefs[k] ? white : ink}
          value={prefs[k]}
          onValueChange={(v) => configure({ [k]: v })}
        />
      </Row>
    )
  }
  const modes = { Light: 'LIGHT', Dark: 'DARK', System: 'SYSTEM' } as const
  const pings = {
    Everyone: 'NETWORK',
    'Same role': 'SAME_ROLE',
    'Same track': 'SAME_TRACK',
    Nobody: 'NOBODY',
  } as const
  return (
    <Page detail title="Settings" refresh={reload}>
      <Card>
        <Row>
          <Moon color={night ? amber : ink} size={20} />
          <T b size={17}>
            Appearance
          </T>
        </Row>
        <Tabs
          items={Object.keys(modes)}
          value={Object.keys(modes).find(
            (k) => modes[k as keyof typeof modes] === prefs.theme_mode,
          )!}
          on={(s) => configure({ theme_mode: modes[s as keyof typeof modes] })}
        />
        {toggle('compact_mode', 'Compact layout')}
      </Card>
      {state}
      <T b size={13}>
        ACCOUNT & VOUCHES
      </T>
      <Card>
        <T b size={18}>
          {user?.display_name}
        </T>
        <T>{user?.email}</T>
        <T>
          {[user?.role_type, user?.track, user?.role_badge]
            .filter(Boolean)
            .join(' · ')}
        </T>
        {data && (
          <>
            <T b size={17}>
              {data.vouch_quota} vouches remaining
            </T>
            <Confirm
              small={false}
              positive
              disabled={!data.vouch_quota}
              label="Generate invite"
              detail="This spends one vouch. Share the code privately. It works once and expires after 48 hours."
              action={async () => {
                await api.invite()
                reload()
                notice('Invite created')
              }}
            />
            <Btn
              icon={ShieldCheck}
              label={show ? 'Hide requests' : 'Review peer requests'}
              on={() => S(!show)}
            />
          </>
        )}
      </Card>
      {data && (
        <Card>
          <T b>Unused invites · {data.invites.length}</T>
          {!data.invites.length && <T>No active codes.</T>}
          {data.invites.map((i) => (
            <Card key={i.invite_code} bg={sand}>
              <T select size={13}>
                {i.invite_code}
              </T>
              <T size={12}>Expires {new Date(i.expires_at).toLocaleString()}</T>
              <Btn
                small
                label="Copy code"
                icon={Copy}
                on={async () => {
                  await Clipboard.setStringAsync(i.invite_code)
                  notice('Invite copied')
                }}
              />
            </Card>
          ))}
        </Card>
      )}
      {show && data && !data.requests.length && (
        <Empty text="No pending requests." />
      )}
      {data?.requests.map((a) => (
        <Card key={a.id}>
          <T b>
            {a.applicant_name} · {a.track}
          </T>
          {a.note && <T>{a.note}</T>}
          <T select>{a.profile_link}</T>
          <Btn
            label="Open profile"
            on={() => Linking.openURL(a.profile_link)}
          />
          <Confirm
            positive
            label="Approve request"
            disabled={!data.vouch_quota}
            detail={'Spend one vouch for ' + a.applicant_name + '?'}
            action={async () => {
              const result = await api.approve(a.id)
              reload()
              await Clipboard.setStringAsync(result.invite_code)
              notice('Invite copied for ' + a.applicant_name)
            }}
          />
        </Card>
      ))}
      <T b size={13}>
        PRIVACY & SAFETY
      </T>
      <Card>
        <T b>Who can open your profile?</T>
        <Tabs
          items={['Network', 'Connections']}
          value={
            prefs.profile_visibility === 'NETWORK' ? 'Network' : 'Connections'
          }
          on={(s) =>
            configure({
              profile_visibility: s === 'Network' ? 'NETWORK' : 'CONNECTIONS',
            })
          }
        />
        <T size={12}>
          Post headers and previous contributions remain visible to their
          audiences.
        </T>
        <T b>Who can ping you?</T>
        <Chips
          items={Object.keys(pings)}
          value={Object.keys(pings).find(
            (k) => pings[k as keyof typeof pings] === prefs.ping_permission,
          )!}
          on={(s) =>
            configure({ ping_permission: pings[s as keyof typeof pings] })
          }
        />
      </Card>
      {data && (
        <Card>
          <T b>Blocked users · {data.blocked.length}</T>
          {!data.blocked.length && <T>No blocked users.</T>}
          {data.blocked.map((b) => (
            <Row key={b.id}>
              <Box>
                <T>{b.display_name}</T>
                <T size={12}>@{b.handle}</T>
              </Box>
              <Confirm
                label="Unblock"
                detail={'Restore interactions with @' + b.handle + '?'}
                action={async () => {
                  await api.block(b.id, true)
                  reload()
                }}
              />
            </Row>
          ))}
        </Card>
      )}
      <T b size={13}>
        DATA & NOTIFICATIONS
      </T>
      <Card>
        {toggle('low_data_mode', 'Low data · tap to load photos')}
        {toggle('compress_images', 'Compress uploads')}
        {toggle('notify_posts', 'Upvotes, replies and reposts')}
        {toggle('notify_circles', 'Posts in my circles')}
        {toggle('notify_invites', 'Invite used')}
        {toggle('notify_pings', 'Requests and connections')}
        {toggle('notify_dms', 'Direct messages')}
        {toggle('notify_breaks', 'Peers joining my ChaiBreak')}
      </Card>
      <Card>
        <T b>Device notifications</T>
        <T size={13}>{pushAvailable ? 'Generic alerts only. Names and private messages stay inside SyncUp. Enable again after seven days.' : 'Push requires a physical device and a configured mobile build with HTTPS. In-app activity is available now.'}</T>
        {device.state}
        {pushAvailable && user && device.data !== undefined && <>
          <Btn label={device.data ? 'Renew alerts for seven days' : 'Enable private alerts'} on={async () => {
            await enablePush(user.id)
            device.reload()
            notice('Device alerts enabled')
          }} />
          {device.data && <Btn label="Disable device alerts" on={async () => {
            await disablePush(user.id)
            device.reload()
            notice('Device alerts disabled')
          }} />}
        </>}
      </Card>
      <Confirm
        small={false}
        label="Sign out"
        detail="End this session on this device."
        action={logout}
      />
      <Card>
        <T b>Deactivate account</T>
        <T size={13}>
          Disables sign-in and revokes unused invites. Past posts and messages
          remain. An administrator must restore access.
        </T>
        <Btn
          label={danger ? 'Cancel deactivation' : 'Review deactivation'}
          on={() => {
            P('')
            D(!danger)
          }}
        />
        {danger && (
          <>
            <Field
              title="Current password"
              secureTextEntry
              value={password}
              on={P}
            />
            <Confirm
              label="Deactivate account"
              disabled={!password}
              detail="You will lose access immediately. You cannot reactivate from the app."
              action={async () => {
                await api.deactivate(password)
                await logout()
              }}
            />
          </>
        )}
      </Card>
    </Page>
  )
}
