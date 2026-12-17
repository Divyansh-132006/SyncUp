import { Confirm } from '@/lib/actions'
import { useState } from 'react'
import { useLocalSearchParams } from 'expo-router'
import { Send } from 'lucide-react-native'
import { api } from '@/lib/api'
import {
  Page,
  Card,
  Row,
  Box,
  Field,
  Btn,
  T,
  Empty,
  amber,
  green,
  sand,
  white,
  useLoad,
  useSession,
  back,
} from '@/lib/ui'
export default function Chat() {
  const { userId } = useLocalSearchParams<{ userId: string }>()
  const { user, notice } = useSession()
  const [text, S] = useState(''),
    [more, M] = useState(false),
    [reason, R] = useState('')
  const { data, state, reload } = useLoad(async () => {
    const p = await api.peers()
    const peer = [...p.accepted, ...p.incoming, ...p.outgoing].find(
      (x) => x.peer_id === userId,
    )
    const messages = peer ? await api.messages(userId) : []
    return {
      peer,
      messages,
      accepted: p.accepted.includes(peer!),
      incoming: p.incoming.includes(peer!),
    }
  }, userId)
  const peer = data?.peer
  return (
    <Page
      end={!more}
      detail
      title={peer?.display_name || 'Direct chat'}
      refresh={reload}
      right={<Btn small label="Safety" on={() => M(!more)} />}
      footer={
        peer && (
          <Row>
            <Box>
              <Field
                maxLength={1000}
                placeholder="Write a message"
                value={text}
                on={S}
              />
            </Box>
            <Btn
              hint="Send"
              icon={Send}
              bg={green}
              disabled={!text.trim()}
              on={async () => {
                await api.send(userId, text)
                S('')
                reload()
              }}
            />
          </Row>
        )
      }
    >
      {state}
      {more && (
        <Card>
          <T b>Privacy & safety</T>
          <Field
            value={reason}
            on={R}
            maxLength={240}
            placeholder="Why are you reporting this peer?"
          />
          <Btn
            label="Submit report"
            disabled={!reason.trim()}
            on={async () => {
              await api.report(userId, reason)
              notice('Report submitted')
              R('')
              M(false)
            }}
          />
          <Confirm
            label="Block this user"
            detail="Block pings, messages and feed visibility between you and this peer?"
            action={async () => {
              await api.block(userId)
              back()
            }}
          />
        </Card>
      )}
      {data &&
        (!peer ? (
          <Card>
            <T>Introduce yourself to open a conversation.</T>
            <Field
              value={text}
              on={S}
              maxLength={160}
              placeholder="Context for your ping"
            />
            <Btn
              bg={green}
              label="Send connection ping"
              on={async () => {
                await api.ping(userId, text || undefined)
                S('')
                reload()
              }}
            />
          </Card>
        ) : (
          <>
            <Card bg={sand}>
              <T b size={13}>
                @{peer.handle} ·{' '}
                {data.accepted ? 'Connected' : 'Connection pending'}
              </T>
              {peer.context_note && <T>{peer.context_note}</T>}
              {data.incoming && (
                <Btn
                  label="Accept connection"
                  small
                  bg={green}
                  on={async () => {
                    await api.respond(peer.id, 'ACCEPTED')
                    reload()
                  }}
                />
              )}
            </Card>
            {!data.messages.length && (
              <Empty text="Say hello to start the conversation." />
            )}
            {data.messages.map((m) => {
              const mine = m.sender_id === user?.id
              return (
                <Card
                  key={m.id}
                  bg={mine ? amber : white}
                  style={{
                    alignSelf: mine ? 'flex-end' : 'flex-start',
                    maxWidth: '84%',
                    gap: 4,
                    borderBottomRightRadius: mine ? 2 : 16,
                    borderBottomLeftRadius: mine ? 16 : 2,
                  }}
                >
                  <T select>{m.body}</T>
                  {mine && (
                    <Confirm
                      label="Hide for me"
                      detail="Hide this message in your chat only. The recipient keeps their copy."
                      action={async () => {
                        await api.hideMessage(m.id)
                        reload()
                      }}
                    />
                  )}
                  <T size={11}>{new Date(m.created_at).toLocaleString()}</T>
                </Card>
              )
            })}
          </>
        ))}
    </Page>
  )
}
