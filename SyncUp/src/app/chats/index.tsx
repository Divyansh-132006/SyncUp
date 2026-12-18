import { useLocalSearchParams } from 'expo-router'
import { Confirm } from '@/lib/actions'
import { useState } from 'react'
import { Pressable } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { api, Peer } from '@/lib/api'
import {
  Page,
  Row,
  Box,
  Avatar,
  Card,
  Btn,
  T,
  Field,
  Tabs,
  Empty,
  usePalette,
  green,
  go,
  useLoad,
} from '@/lib/ui'
export default function Chats() {
  const { fg } = usePalette()
  const { requests } = useLocalSearchParams()
  const [tab, set] = useState(requests === '1' ? 'Pings & Requests' : 'Messages'),
    [q, Q] = useState('')
  const { data, state, reload } = useLoad(api.peers)
  const match = (p: Peer) =>
    (p.display_name + ' ' + p.handle).toLowerCase().includes(q.toLowerCase())
  function entry(p: Peer, label: string) {
    return (
      <Card key={p.id}>
        <Pressable
          accessibilityRole="button"
          onPress={() => go('/chats/' + p.peer_id)}
        >
          <Row>
            <Avatar url={p.avatar_url} name={p.display_name} />
            <Box>
              <T size={16} b>
                {p.display_name}
              </T>
              <T size={12}>
                @{p.handle} · {label}
              </T>
            </Box>
            <ChevronRight size={19} color={fg} />
          </Row>
        </Pressable>
        {p.context_note && <T size={14}>{p.context_note}</T>}
        {label === 'Incoming' && (
          <Row>
            <Box>
              <Btn
                small
                label="Accept"
                bg={green}
                on={async () => {
                  await api.respond(p.id, 'ACCEPTED')
                  reload()
                }}
              />
            </Box>
            <Box>
              <Confirm
                label="Ignore"
                detail="Ignore the ping and close this conversation?"
                action={async () => {
                  await api.respond(p.id, 'IGNORED')
                  reload()
                }}
              />
            </Box>
          </Row>
        )}
        {label === 'Connected' && (
          <Confirm
            label="Remove connection"
            detail="Close access to this conversation for both people. History returns if you reconnect."
            action={async () => {
              await api.disconnect(p.id)
              reload()
            }}
          />
        )}
        {label === 'Sent' && (
          <Confirm
            label="Withdraw ping"
            detail="Cancel the request and close this conversation?"
            action={async () => {
              await api.disconnect(p.id)
              reload()
            }}
          />
        )}
      </Card>
    )
  }
  return (
    <Page title="Chats" refresh={reload}>
      <Tabs items={['Messages', 'Pings & Requests']} value={tab} on={set} />
      <Field value={q} on={Q} placeholder="Search people" />
      {state}
      {data &&
        (tab === 'Messages' ? (
          <>
            <T b>Conversations</T>
            {![...data.accepted, ...data.outgoing, ...data.incoming].some(
              match,
            ) && <Empty text="Ping a peer from the feed to start a chat." />}
            {data.accepted.filter(match).map((p) => entry(p, 'Connected'))}
            {[...data.outgoing, ...data.incoming]
              .filter(match)
              .map((p) => entry(p, 'Pending'))}
          </>
        ) : (
          <>
            <T b>Incoming pings</T>
            {!data.incoming.some(match) && (
              <Empty text="No incoming requests." />
            )}
            {data.incoming.filter(match).map((p) => entry(p, 'Incoming'))}
            <T b>Sent pings</T>
            {!data.outgoing.some(match) && (
              <Empty text="No outgoing requests." />
            )}
            {data.outgoing.filter(match).map((p) => entry(p, 'Sent'))}
          </>
        ))}
    </Page>
  )
}
