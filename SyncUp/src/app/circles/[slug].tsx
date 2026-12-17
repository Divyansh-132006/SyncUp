import { Confirm } from '@/lib/actions'
import { useState } from 'react'
import { useLocalSearchParams } from 'expo-router'
import { api } from '@/lib/api'
import { PostCard } from '@/lib/post'
import {
  Page,
  Card,
  T,
  Btn,
  Field,
  Tabs,
  Chips,
  Empty,
  amber,
  green,
  rust,
  sand,
  go,
  useLoad,
  useSession,
} from '@/lib/ui'
export default function Circle() {
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const [tab, set] = useState('Posts'),
    [kind, K] = useState('NOTE'),
    [body, B] = useState('')
  const { data, state, reload } = useLoad(
    async () => {
      const c = (await api.circles(slug)).find((x) => x.slug === slug)
      if (!c) throw Error('Circle not found')
      const posts =
        c.joined && tab === 'Posts'
          ? (await api.posts('my_circles')).filter((p) => p.circle_id === c.id)
          : []
      const items = c.joined && tab !== 'Posts' ? await api.board(slug) : []
      return { c, posts, items, at: Date.now() }
    },
    slug + tab,
    60000,
  )
  const { user } = useSession()
  const c = data?.c
  return (
    <Page
      detail
      title={c?.name || slug}
      refresh={reload}
      right={
        c &&
        (c.joined ? (
          <Confirm
            label="Leave"
            detail="Leave this circle and lose access to its board and posts?"
            action={async () => {
              await api.membership(c)
              reload()
            }}
          />
        ) : (
          <Btn
            small
            bg={green}
            label="Join"
            on={async () => {
              await api.membership(c)
              reload()
            }}
          />
        ))
      }
    >
      {state}
      {data && (
        <>
          {!!c?.description && <T>{c.description}</T>}
          {!c?.joined ? (
            <Empty text="Join to view the posts and board." />
          ) : (
            <>
              <Tabs items={['Posts', '24h Board']} value={tab} on={set} />
              {tab === 'Posts' ? (
                <>
                  <Btn
                    bg={amber}
                    label="Write to this circle"
                    on={() => go('/create?circle=' + slug)}
                  />
                  {!data.posts.length && (
                    <Empty text="No recent posts in this circle." />
                  )}
                  {data.posts.map((p) => (
                    <PostCard key={p.id} p={p} refresh={reload} />
                  ))}
                </>
              ) : (
                <>
                  <Card bg={sand}>
                    <T b>Disappears after 24 hours</T>
                    <Chips
                      items={['NOTE', 'LINK', 'QUESTION']}
                      value={kind}
                      on={K}
                    />
                    <Field
                      maxLength={280}
                      value={body}
                      on={B}
                      placeholder="Pin something useful"
                    />
                    <Btn
                      label="Pin to board"
                      bg={green}
                      on={async () => {
                        await api.pin(slug, kind, body)
                        B('')
                        reload()
                      }}
                    />
                  </Card>
                  {!data.items.length && <Empty text="The board is clear." />}
                  {data.items.map((i) => (
                    <Card key={i.id}>
                      <T size={12} b color={rust}>
                        {i.kind} ·{' '}
                        {Math.ceil(
                          (Date.parse(i.expires_at) - data.at) / 60000,
                        )}{' '}
                        min left
                      </T>
                      <T select>{i.content}</T>
                      {user?.id === i.author_id && (
                        <Confirm
                          label="Delete board item"
                          detail="Remove this item from the board now?"
                          action={async () => {
                            await api.deleteItem(slug, i.id)
                            reload()
                          }}
                        />
                      )}
                    </Card>
                  ))}
                </>
              )}
            </>
          )}
        </>
      )}
    </Page>
  )
}
