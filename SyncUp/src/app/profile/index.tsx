import { LinkActions, Confirm } from '@/lib/actions'
import { useState } from 'react'
import { Settings, PenLine } from 'lucide-react-native'
import { api, Failure } from '@/lib/api'
import { PostCard } from '@/lib/post'
import {
  Page,
  Card,
  Avatar,
  Badge,
  Row,
  Box,
  Btn,
  T,
  Tabs,
  Empty,
  useLoad,
  useSession,
  amber,
  green,
  sand,
  go,
} from '@/lib/ui'
export default function Profile() {
  const [tab, set] = useState('Posts')
  const { user, prefs } = useSession()
  const { data, state, reload } = useLoad(
    async () => {
      const [me, peers, circles] = await Promise.all([
        api.me(),
        api.peers(),
        api.circles(),
      ])
      const ids = tab === 'Bookmarks' ? prefs.saved : prefs.replies
      const posts =
        tab === 'Posts'
          ? (await api.posts()).filter((p) => p.author_id === me.id)
          : []
      const threads =
        tab === 'Posts'
          ? []
          : await Promise.all(
              ids.map(async (id) => {
                try {
                  return await api.detail(id)
                } catch (e) {
                  if (e instanceof Failure && e.status === 404) return null
                  throw e
                }
              }),
            )
      return {
        me,
        connections: peers.accepted.length,
        circles: circles.filter((c) => c.joined).length,
        posts,
        threads,
      }
    },
    tab + prefs.saved.join(',') + prefs.replies.join(','),
  )
  const me = data?.me || user
  if (!me) return null
  return (
    <Page
      title="My profile"
      refresh={reload}
      right={
        <Btn
          icon={Settings}
          label="Settings"
          small
          on={() => go('/settings')}
        />
      }
    >
      <Card>
        <Row>
          <Avatar
            size={68}
            url={me.avatar_url}
            name={me.display_name}
            bg={amber}
          />
          <Box>
            <T b size={21}>
              {me.display_name}
            </T>
            <T size={13}>@{me.handle}</T>
          </Box>
          <Badge role={me.role_type} />
        </Row>
        <T b color={green}>
          {[me.track, me.role_badge].filter(Boolean).join(' · ') ||
            'Add a track to your card'}
        </T>
        {!!me.bio && <T>{me.bio}</T>}
        <LinkActions path={'/profile/' + me.id} />
        <Btn
          label="Edit profile"
          bg={sand}
          icon={PenLine}
          on={() => go('/profile/edit')}
        />
      </Card>
      {state}
      {data && (
        <Card bg={sand}>
          <Row>
            {[
              ['Connections', data.connections],
              ['Circles', data.circles],
              ['Vouches left', me.vouch_quota],
            ].map(([k, v]) => (
              <Box key={k}>
                <T size={24} center b>
                  {v}
                </T>
                <T center size={11}>
                  {k}
                </T>
              </Box>
            ))}
          </Row>
        </Card>
      )}
      <T b>Skills</T>
      <Row wrap>
        {prefs.skills.length ? (
          prefs.skills.map((s) => (
            <Btn
              small
              label={s}
              key={s}
              bg={sand}
              on={() => go('/profile/edit')}
            />
          ))
        ) : (
          <Btn
            small
            label="+ Add skills on this device"
            on={() => go('/profile/edit')}
          />
        )}
      </Row>
      <Tabs items={['Posts', 'Replies', 'Bookmarks']} value={tab} on={set} />
      <T size={12}>
        {tab === 'Posts'
          ? 'From the latest 100 feed posts'
          : 'Saved on this device'}
      </T>
      {data && !data.posts.length && !data.threads.some(Boolean) && (
        <Empty text={'No visible ' + tab.toLowerCase() + ' here yet.'} />
      )}
      {data?.posts.map((p) => (
        <PostCard p={p} key={p.id} refresh={reload} />
      ))}
      {data?.threads.map(
        (p) =>
          p &&
          (tab === 'Bookmarks' ? (
            <PostCard p={p} key={p.id} refresh={reload} />
          ) : (
            p.replies
              .filter((r) => r.author_id === me.id)
              .map((r) => (
                <Card key={r.id}>
                  <Confirm
                    label="Delete reply"
                    detail="Permanently delete your reply? Responses will stay in the thread."
                    action={async () => {
                      await api.deleteReply(p.id, r.id)
                      reload()
                    }}
                  />
                  <T>{r.body}</T>
                  <Btn
                    small
                    label={'Thread by @' + p.handle}
                    on={() => go('/post/' + p.id)}
                  />
                </Card>
              ))
          )),
      )}
    </Page>
  )
}
