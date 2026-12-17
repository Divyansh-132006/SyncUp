import { useLocalSearchParams } from 'expo-router'
import { api } from '@/lib/api'
import {
  Avatar,
  Badge,
  Card,
  T,
  Page,
  useLoad,
  Row,
  Box,
  Btn,
  green,
  ping,
  useSession,
} from '@/lib/ui'
import { LinkActions } from '@/lib/actions'
export default function PeerProfile() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { user } = useSession()
  const { data, state, reload } = useLoad(() => api.publicProfile(id), id)
  return (
    <Page title="Profile" detail refresh={reload}>
      {state}
      {data && (
        <Card>
          <Row>
            <Avatar size={64} name={data.display_name} url={data.avatar_url} />
            <Box>
              <T size={20} b>
                {data.display_name}
              </T>
              <T>@{data.handle}</T>
            </Box>
            <Badge role={data.role_type} />
          </Row>
          <T b>{[data.track, data.role_badge].filter(Boolean).join(' · ')}</T>
          {!!data.bio && <T>{data.bio}</T>}
          <LinkActions path={'/profile/' + id} />
          {id !== user?.id && (
            <Btn label="Ping or open chat" bg={green} on={() => ping(id)} />
          )}
        </Card>
      )}
    </Page>
  )
}
