import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { CheckCheck, Settings } from 'lucide-react-native'
import { api, Activity } from '@/lib/api'
import { Page, Card, Avatar, Box, Row, T, Btn, Empty, Tabs, amber, sand, ago, go, useLoad, useSession } from '@/lib/ui'

const labels = {
  like: 'upvoted your post',
  comment: 'commented on your post',
  reply: 'replied to your comment',
  repost: 'reposted your post',
  ping: 'sent a connection request',
  accepted: 'accepted your connection request',
  dm: 'sent a message',
  circle: 'posted in your circle',
  break: 'joined your ChaiBreak',
  invite: 'joined SyncUp with your invite',
}

function day(date: string) {
  const now = new Date()
  const local = new Date(date).toDateString()
  if (local === now.toDateString()) return 'Today'
  now.setDate(now.getDate() - 1)
  return local === now.toDateString() ? 'Yesterday' : 'Earlier'
}

function destination(item: Activity) {
  switch (item.kind) {
    case 'ping': return '/chats?requests=1'
    case 'accepted':
    case 'dm': return '/chats/' + item.target
    case 'invite': return '/profile/' + item.target
    case 'break': return '/breaks'
    default: return '/post/' + item.target
  }
}

export default function Notifications() {
  const [filter, setFilter] = useState('All')
  const [limit, setLimit] = useState(40)
  const { notice } = useSession()
  const { data, state, reload } = useLoad(() => api.inbox(limit), String(limit), 45000)
  const items = data?.items.filter(i => filter === 'All' || i.unread) ?? []
  async function open(item: Activity) {
    try {
      await api.readActivity({ id: item.id })
      reload()
      go(destination(item))
    } catch (error) {
      notice((error as Error).message)
      reload()
    }
  }
  return (
    <Page detail title="Activity" refresh={reload}
      right={<Btn small icon={Settings} hint="Notification settings" on={() => go('/settings')} />}>
      <Row>
        <Box>
          <T size={24} b>{data ? data.unread ? data.unread + ' unread' : 'All caught up' : 'Notifications'}</T>
          <T size={12}>Last 30 days</T>
        </Box>
        {!!data?.unread && <Btn small icon={CheckCheck} label="Read all" on={async () => {
          await api.readActivity({ all: true })
          reload()
        }} />}
      </Row>
      <Tabs items={['All','Unread']} value={filter} on={setFilter} />
      {state}
      {data && !items.length && <Empty text={data.unread ? 'Load older activity to find unread updates.' : filter === 'Unread' ? 'No unread activity.' : 'Replies, connections and other updates will appear here.'} />}
      {items.map((item,index) => (
        <View key={item.id} style={{ gap: 10 }}>
          {(!index || day(items[index-1].created_at) !== day(item.created_at)) &&
            <T b size={13}>{day(item.created_at)}</T>}
          <Pressable accessibilityRole="button" accessibilityHint={item.unread ? 'Unread. Opens activity.' : 'Open activity'}
            onPress={() => open(item)}>
            <Card bg={item.unread ? sand : undefined}>
              <Row>
                <Avatar name={item.display_name} url={item.avatar_url} />
                <Box>
                  <T b>{item.display_name}{item.kind === 'like' && item.total > 1 ? ' and ' + (item.total - 1) + (item.total === 2 ? ' other' : ' others') : ''}</T>
                  <T size={14}>{item.kind === 'dm' && item.total > 1 ? 'sent ' + item.total + ' messages' : labels[item.kind]}</T>
                </Box>
                <T size={12}>{ago(item.created_at)}</T>
                {item.unread && <View style={{ width: 9, height: 9, backgroundColor: amber, borderRadius: 5 }} />}
              </Row>
            </Card>
          </Pressable>
        </View>
      ))}
      {data?.items.length === limit && limit < 500 && <Btn label="Load older activity" on={() => setLimit(Math.min(500,limit+40))} />}
    </Page>
  )
}
