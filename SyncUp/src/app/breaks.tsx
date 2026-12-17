import { Confirm } from '@/lib/actions'
import { useEffect, useState } from 'react'
import { MicOff, Hand, Headphones, Radio } from 'lucide-react-native'
import { api, Room } from '@/lib/api'
import {
  Page,
  Row,
  Box,
  Avatar,
  Card,
  Btn,
  T,
  Field,
  Empty,
  Chips,
  white,
  green,
  amber,
  useLoad,
  useSession,
} from '@/lib/ui'
const panel = '#1C1E1D'
export default function Breaks() {
  const { prefs, user, change } = useSession()
  const [topic, Tp] = useState(''),
    [show, S] = useState(false),
    [role, R] = useState('LISTENER'),
    [now, N] = useState(() => Date.now())
  const { data, state, reload } = useLoad(
    async () => ({ rooms: await api.rooms(), at: Date.now() }),
    '',
    15000,
  )
  useEffect(() => {
    const timer = setInterval(() => N(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const active = data?.rooms.find((r) => r.id === prefs.room?.id)
  const left = (r: Room) =>
    Math.max(
      0,
      Math.min(
        300,
        r.remaining_seconds - Math.floor((now - (data?.at || now)) / 1000),
      ),
    )
  const clock = (r: Room) =>
    String(Math.floor(left(r) / 60)).padStart(2, '0') +
    ':' +
    String(left(r) % 60).padStart(2, '0')
  function enter(r: Room, as: string) {
    change({ room: { id: r.id, role: as, until: Date.parse(r.expires_at) } })
    S(false)
    Tp('')
    reload()
  }
  const speaking = prefs.room?.role === 'SPEAKER'
  if (active && left(active) > 0)
    return (
      <Page
        night
        title="ChaiBreak"
        right={
          <T color={amber} b>
            LIVE
          </T>
        }
        refresh={reload}
        footer={
          <Row>
            <Row>
              <MicOff color={white} accessibilityLabel="Audio unavailable" />
              <Hand
                color={white}
                accessibilityLabel="Hand signals unavailable"
              />
            </Row>
            <Box>
              {active.host_id === user?.id && (
                <Confirm
                  label="End room"
                  detail="End the break for everyone immediately?"
                  action={async () => {
                    await api.end(active.id)
                    change({ room: null })
                    reload()
                  }}
                />
              )}
              <Confirm
                label="Step out"
                detail="Leave the room? If you are the last speaker the room will close."
                action={async () => {
                  await api.leave(active.id)
                  change({ room: null })
                  reload()
                }}
              />
            </Box>
          </Row>
        }
      >
        <T color={white} b center size={22}>
          {active.topic}
        </T>
        <T color={amber} b center size={66}>
          {clock(active)}
        </T>
        <T center color={white}>
          MINUTES LEFT / {active.participant_count} in the room
        </T>
        <Row>
          <Box>
            <Card
              bg={panel}
              style={{
                alignItems: 'center',
                borderColor: speaking ? amber : white,
              }}
            >
              <Avatar name={user!.display_name} bg={amber} />
              <T color={white} b>
                You
              </T>
              <T color={amber} size={12}>
                {prefs.room?.role}
              </T>
            </Card>
          </Box>
          <Box>
            <Card
              bg={panel}
              style={{ alignItems: 'center', borderColor: white }}
            >
              <Headphones color={white} />
              <T size={24} color={white} b>
                +{active.participant_count - 1}
              </T>
              <T color={white} size={12}>
                OTHER PEERS
              </T>
            </Card>
          </Box>
        </Row>
        <T center color={white} size={13}>
          Timed room only. Audio and hand signals are unavailable.
        </T>
      </Page>
    )
  return (
    <Page
      night
      title="ChaiBreak"
      refresh={reload}
      right={
        <Btn bg={amber} small icon={Radio} label="Start" on={() => S(!show)} />
      }
    >
      <T color={amber} b size={12}>
        05:00 / TIMED ROOMS
      </T>
      <T color={white} size={25} b>
        Take five together.
      </T>
      <T color={white} size={14}>
        Join a timed break. Audio is unavailable.
      </T>
      {show && (
        <Card>
          <Field
            maxLength={120}
            title="Topic"
            placeholder="What’s on your mind?"
            value={topic}
            on={Tp}
          />
          <Btn
            bg={amber}
            label="Start 5 minutes"
            on={async () => enter(await api.start(topic), 'SPEAKER')}
          />
        </Card>
      )}
      <Chips items={['LISTENER', 'SPEAKER']} value={role} on={R} />
      {state}
      {data && !data.rooms.some((r) => left(r) > 0) && (
        <Empty text="No live rooms. Start one for five minutes." />
      )}
      {data?.rooms
        .filter((r) => left(r) > 0)
        .map((r) => (
          <Card key={r.id} bg={panel} style={{ borderColor: amber }}>
            {r.host_id === user?.id && (
              <Confirm
                label="End room"
                detail="End this break for everyone?"
                action={async () => {
                  await api.end(r.id)
                  reload()
                }}
              />
            )}
            <Row>
              <Box>
                <T color={white} b size={19}>
                  {r.topic}
                </T>
              </Box>
              <T b size={23} color={amber}>
                {clock(r)}
              </T>
            </Row>
            <Row>
              <Box>
                <T color={white}>
                  {r.participant_count} / {r.max_participants} joined
                </T>
              </Box>
              <Btn
                icon={Headphones}
                label="Join"
                disabled={r.participant_count >= r.max_participants}
                bg={green}
                on={async () => {
                  await api.join(r.id, role)
                  enter(r, role)
                }}
              />
            </Row>
          </Card>
        ))}
    </Page>
  )
}
