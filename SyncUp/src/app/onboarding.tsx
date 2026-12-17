import { useState } from 'react'
import { KeyRound, ArrowUpRight } from 'lucide-react-native'
import { api, save, Role } from '@/lib/api'
import {
  Page,
  Row,
  Box,
  Card,
  T,
  Field,
  Btn,
  Tabs,
  Chips,
  Avatar,
  Badge,
  amber,
  green,
  sand,
  useSession,
} from '@/lib/ui'
export default function Onboarding() {
  const [tab, set] = useState('Invite'),
    [role, roleSet] = useState<Role>('STUDENT'),
    [track, pick] = useState('Engineering'),
    [year, choose] = useState('Year 1')
  const [name, N] = useState(''),
    [email, E] = useState(''),
    [handle, H] = useState(''),
    [password, P] = useState(''),
    [code, C] = useState(''),
    [link, L] = useState(''),
    [note, M] = useState(''),
    [sent, S] = useState(false)
  const { setUser, notice } = useSession()
  const login = tab === 'Sign in',
    apply = tab === 'Get vouched',
    student = role === 'STUDENT'
  async function submit() {
    if (apply) {
      await api.apply({
        applicant_name: name,
        applicant_email: email,
        role_type: role,
        track,
        profile_link: link,
        note: [year, note].join(' · ').trim(),
      })
      S(true)
      return
    }
    const auth = login
      ? await api.login(email, password)
      : await api.register({
          email,
          password,
          role_type: role,
          handle,
          display_name: name,
          invite_code: code.trim(),
        })
    await save(auth)
    let u = auth.user
    if (!login)
      try {
        u = await api.edit({ track, role_badge: year })
      } catch {
        notice('Account created. Finish your card in Edit profile.')
      }
    setUser(u)
  }
  return (
    <Page
      plain
      title="SyncUp"
      right={
        <T b size={11}>
          PEER NETWORK
        </T>
      }
    >
      <T size={30} b>
        {login
          ? 'Welcome back.'
          : apply
            ? 'Meet your first peer.'
            : 'Your circle starts here.'}
      </T>
      <T>Students and professionals, introduced by people who know them.</T>
      <Tabs items={['Invite', 'Get vouched', 'Sign in']} value={tab} on={set} />
      {apply && sent ? (
        <Card bg={sand}>
          <T b>Request sent</T>
          <T>A member can share a code with you after approval.</T>
          <Btn label="Use invite" on={() => set('Invite')} />
        </Card>
      ) : (
        <>
          {!login && (
            <>
              {!apply && (
                <Field
                  title="Peer invite code"
                  value={code}
                  on={C}
                  placeholder="Paste your single-use code"
                />
              )}
              <Tabs
                items={['Student', 'Employee']}
                value={student ? 'Student' : 'Employee'}
                on={(v) => {
                  roleSet(v === 'Student' ? 'STUDENT' : 'EMPLOYEE')
                  choose(v === 'Student' ? 'Year 1' : '0–2 yrs')
                }}
              />
              <Field
                title="Display name"
                autoCapitalize="words"
                value={name}
                on={N}
              />
              {!apply && (
                <Field
                  title="Handle"
                  value={handle}
                  on={H}
                  placeholder="letters, digits, underscores"
                />
              )}
              <T b>Track</T>
              <Chips
                items={[
                  'Engineering',
                  'Design',
                  'Product',
                  'Business',
                  'Research',
                  'Other',
                ]}
                value={track}
                on={pick}
              />
              <Chips
                items={
                  student
                    ? ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Grad']
                    : ['0–2 yrs', '3–5 yrs', '6–10 yrs', '10+ yrs']
                }
                value={year}
                on={choose}
              />
              <Card bg={sand}>
                <T b size={11}>
                  SOCIAL CARD / PREVIEW
                </T>
                <Row>
                  <Avatar name={name} bg={amber} />
                  <Box>
                    <T b>{name || 'Your name'}</T>
                    <T size={13}>
                      {handle ? '@' + handle + ' · ' : ''}
                      {track} · {year}
                    </T>
                  </Box>
                  <Badge role={role} />
                </Row>
              </Card>
            </>
          )}
          <Field
            title={login ? 'Email or handle' : 'Email'}
            value={email}
            on={E}
            autoComplete="email"
          />
          {apply ? (
            <>
              <Field
                title="Public profile link"
                placeholder="https://"
                keyboardType="url"
                value={link}
                on={L}
              />
              <Field
                title="A note to peers"
                maxLength={470}
                multiline
                value={note}
                on={M}
              />
            </>
          ) : (
            <Field
              title="Password"
              placeholder="At least 8 characters"
              value={password}
              secureTextEntry
              on={P}
            />
          )}
          <Btn
            icon={login ? KeyRound : ArrowUpRight}
            label={
              login ? 'Sign in' : apply ? 'Request a vouch' : 'Create account'
            }
            bg={apply ? green : amber}
            on={submit}
          />
        </>
      )}
    </Page>
  )
}
