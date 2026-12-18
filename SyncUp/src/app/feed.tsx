import { Bell } from 'lucide-react-native'
import { useState } from 'react'
import { ScrollView } from 'react-native'
import { api } from '@/lib/api'
import { PostCard } from '@/lib/post'
import {
  Page,
  Row,
  T,
  Card,
  Chips,
  Btn,
  Box,
  Field,
  Empty,
  Create,
  Tabs,
  useLoad,
  useSession,
  green,
  sand,
  amber,
  go,
} from '@/lib/ui'
const tabs = ['For You', 'My Circles', 'Student ↔ Pro']
export default function Feed() {
  const [tab, set] = useState(tabs[0]),
    [mode, pick] = useState('STUDY'),
    [label, L] = useState(''),
    [edit, E] = useState(false),
    [pages, P] = useState(1)
  const { user } = useSession()
  const { data: badge } = useLoad(() => api.inbox(1), '', 45000)
  const tabId = ['for_you', 'my_circles', 'cross_role'][tabs.indexOf(tab)]
  const { data, state, reload } = useLoad(
    async () => {
      const [groups, status] = await Promise.all([
        Promise.all(
          Array.from({ length: pages }, (_, i) => api.posts(tabId, i * 15, 15)),
        ),
        api.statuses(),
      ])
      return { posts: groups.flat(), status }
    },
    tab + pages,
    60000,
  )
  return (
    <Page title="SyncUp" right={<Row><Btn small icon={Bell} hint={String(badge?.unread ?? 0) + " unread notifications"} label={badge?.unread ? String(Math.min(99,badge.unread)) : undefined} bg={badge?.unread ? amber : undefined} on={() => go("/notifications")} /><Create /></Row>} refresh={reload}>
      <Tabs
        items={tabs}
        value={tab}
        on={(x) => {
          set(x)
          P(1)
        }}
      />
      <Row>
        <Box>
          <T size={12} b>
            LIVE NOW / {data?.status.length ?? 0}
          </T>
        </Box>
        <Btn
          small
          bg={sand}
          label={edit ? 'Cancel' : '+ Check in'}
          on={() => E(!edit)}
        />
      </Row>
      {edit && (
        <Card>
          <Chips
            items={['STUDY', 'WORK', 'BREAK', 'OPEN']}
            value={mode}
            on={pick}
          />
          <Field
            maxLength={100}
            placeholder="What are you up to?"
            value={label}
            on={L}
          />
          <Btn
            label="Share for 1 hour"
            bg={green}
            on={async () => {
              await api.check(mode, label || mode)
              E(false)
              reload()
            }}
          />
          {data?.status.some((s) => s.user_id === user?.id) && (
            <Btn
              label="Clear status"
              on={async () => {
                await api.clear()
                E(false)
                reload()
              }}
            />
          )}
        </Card>
      )}
      {!!data?.status.length && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Row>
            {data.status.map((s) => (
              <Btn
                small
                key={s.user_id}
                bg={s.user_id === user?.id ? amber : sand}
                label={s.display_name + ' · ' + s.mode + ' / ' + s.label}
                on={() =>
                  s.user_id === user?.id ? E(true) : go('/chats/' + s.user_id)
                }
              />
            ))}
          </Row>
        </ScrollView>
      )}
      {state}
      {data && !data.posts.length && (
        <Empty text="No posts yet. Start a conversation or join a circle." />
      )}
      {data?.posts.map((p) => (
        <PostCard key={p.id} p={p} refresh={reload} />
      ))}
      {data?.posts.length === pages * 15 && (
        <Btn label="Load more" on={() => P(pages + 1)} />
      )}
    </Page>
  )
}
