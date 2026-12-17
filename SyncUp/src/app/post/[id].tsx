import { Confirm } from '@/lib/actions'
import { useState } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { Send } from 'lucide-react-native'
import { api, Reply } from '@/lib/api'
import { PostCard } from '@/lib/post'
import {
  Page,
  Row,
  Card,
  Box,
  T,
  Btn,
  Field,
  Empty,
  useSession,
  useLoad,
  ago,
  green,
  amber,
  ping,
} from '@/lib/ui'
export default function Thread() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { data, state, reload } = useLoad(() => api.detail(id), id)
  const [body, set] = useState(''),
    [parent, pick] = useState<Reply>()
  const { user, prefs, change } = useSession()
  function branch(pid: string | null, depth = 0): React.ReactNode {
    return data?.replies
      .filter((r) => r.parent_reply_id === pid)
      .map((r) => (
        <View key={r.id} style={{ gap: 8 }}>
          <Card
            style={{
              marginLeft: Math.min(depth, 3) * 14,
              borderLeftColor: depth ? amber : undefined,
            }}
          >
            <Row>
              <Box>
                <T b size={13}>
                  {r.author_id === user?.id
                    ? 'You'
                    : r.author_id === data?.author_id
                      ? data.display_name
                      : 'Peer ' + r.author_id.slice(0, 5)}{' '}
                  · {ago(r.created_at)}
                </T>
              </Box>
              {r.author_id !== user?.id && (
                <Btn small label="Ping" on={() => ping(r.author_id, r.body)} />
              )}
              <Btn small label="Reply" on={() => pick(r)} />
            </Row>
            <T>{r.body}</T>
            {r.author_id === user?.id && (
              <Confirm
                label="Delete reply"
                detail="Delete this reply permanently? Responses will stay in the thread."
                action={async () => {
                  await api.deleteReply(id, r.id)
                  if (parent?.id === r.id) pick(undefined)
                  reload()
                }}
              />
            )}
          </Card>
          {branch(r.id, depth + 1)}
        </View>
      ))
  }
  return (
    <Page
      detail
      title="Thread"
      refresh={reload}
      footer={
        data && (
          <>
            {parent && (
              <Btn
                small
                label="Cancel nested reply"
                on={() => pick(undefined)}
              />
            )}
            <Row>
              <Box>
                <Field
                  value={body}
                  on={set}
                  maxLength={400}
                  placeholder={parent ? 'Reply to this comment' : 'Add a reply'}
                />
              </Box>
              <Btn
                icon={Send}
                hint="Send reply"
                disabled={!body.trim()}
                bg={green}
                on={async () => {
                  await api.reply(id, body, parent?.id)
                  change({
                    replies: [id, ...prefs.replies.filter((x) => x !== id)],
                  })
                  set('')
                  pick(undefined)
                  reload()
                }}
              />
            </Row>
          </>
        )
      }
    >
      {state}
      {data && (
        <>
          <PostCard p={data} refresh={reload} thread />
          <T b>Replies · {data.reply_count}</T>
          {data.replies.length ? (
            branch(null)
          ) : (
            <Empty text="Be the first to reply." />
          )}
        </>
      )}
    </Page>
  )
}
