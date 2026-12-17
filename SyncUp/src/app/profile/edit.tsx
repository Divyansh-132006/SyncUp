import { useSelection } from '@/lib/photo'
import { useState } from 'react'
import { api, Role } from '@/lib/api'
import {
  Page,
  Card,
  Row,
  Box,
  Avatar,
  Badge,
  Field,
  T,
  Tabs,
  Btn,
  back,
  amber,
  useSession,
} from '@/lib/ui'
export default function Edit() {
  const { user, prefs, change, setUser, notice } = useSession()
  const me = user!
  const photo = useSelection(true, me.avatar_url)
  const [name, N] = useState(me.display_name),
    [bio, B] = useState(me.bio || ''),
    [track, Tr] = useState(me.track || ''),
    [badge, Ba] = useState(me.role_badge || ''),
    [role, R] = useState<Role>(me.role_type),
    [skills, S] = useState(prefs.skills.join(', '))
  return (
    <Page
      detail
      title="Edit profile"
      footer={
        <Btn
          label="Save changes"
          bg={amber}
          disabled={!name.trim() || photo.busy}
          on={async () => {
            const data = await api.edit({
              avatar_url: await photo.upload(),
              display_name: name,
              role_type: role,
              track: track.trim() || null,
              bio: bio.trim() || null,
              role_badge: badge.trim() || null,
            })
            setUser(data)
            change({
              skills: [
                ...new Set(
                  skills
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
                ),
              ],
            })
            back()
            notice('Profile updated')
          }}
        />
      }
    >
      <Card>
        <Row>
          <Avatar
            size={74}
            preview={photo.preview}
            url={photo.existing}
            name={name}
            bg={amber}
          />
          <Box>
            <T b>{name}</T>
            <T>@{me.handle}</T>
          </Box>
          <Badge role={role} />
        </Row>
        {photo.controls}
      </Card>
      <Field title="Display name" value={name} on={N} maxLength={80} />
      <Tabs
        items={['Student', 'Employee']}
        value={role === 'STUDENT' ? 'Student' : 'Employee'}
        on={(s) => R(s === 'Student' ? 'STUDENT' : 'EMPLOYEE')}
      />
      <Field title="Track" maxLength={80} value={track} on={Tr} />
      <Field title="Role badge / year" maxLength={80} value={badge} on={Ba} />
      <Field
        title={'About · ' + bio.length + '/160'}
        maxLength={160}
        value={bio}
        on={B}
        multiline
      />
      <Field
        title="Skills on this device · comma separated"
        maxLength={200}
        value={skills}
        on={S}
      />
    </Page>
  )
}
