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
function PasswordReset({ initial, close }: {
  initial: string
  close: (email: string, changed: boolean) => void
}) {
  const [email, setEmail] = useState(initial.includes('@') ? initial : '')
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const { notice } = useSession()
  const address = email.trim().toLowerCase()
  async function request() {
    setBusy(true)
    try {
      await api.requestReset(address)
      setSent(true)
      setCode('')
      notice('If the account exists, check your inbox and spam folder.')
    } finally {
      setBusy(false)
    }
  }
  async function change() {
    if (password !== confirm) return notice('Passwords do not match.')
    setBusy(true)
    try {
      await api.resetPassword(address, code, password)
      close(address, true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Page plain title="SyncUp">
      <T b size={28}>Reset password</T>
      {sent ? (
        <>
          <T>If {address} is registered, a six-digit code will be sent to the account email. It expires in 5 minutes.</T>
          <Field title="Reset code" keyboardType="number-pad" autoComplete="one-time-code"
            value={code} maxLength={6} on={setCode} />
          <Field title="New password" placeholder="At least 8 characters" value={password}
            autoComplete="new-password" secureTextEntry autoCorrect={false} on={setPassword} />
          <Field title="Confirm new password" value={confirm}
            autoComplete="new-password" secureTextEntry autoCorrect={false} on={setConfirm} />
          <T size={13}>Changing your password signs you out on all devices.</T>
          <Btn label="Reset password" bg={amber} on={change}
            disabled={busy || !/^\d{6}$/.test(code) || password.length < 8 || !confirm} />
          <Btn label="Resend code after 60 seconds" disabled={busy} on={request} />
          <Btn label="Change email" disabled={busy} on={() => {
            setSent(false)
            setCode('')
            setPassword('')
            setConfirm('')
          }} />
        </>
      ) : (
        <>
          <T>Enter the email you used to join SyncUp.</T>
          <Field title="Account email" autoComplete="email" keyboardType="email-address"
            autoCorrect={false} editable={!busy} value={email} on={setEmail} />
          <Btn label="Send reset code" bg={amber} on={request} disabled={busy || !address} />
        </>
      )}
      <Btn label="Back to sign in" disabled={busy} on={() => close(address, false)} />
    </Page>
  )
}

export default function Onboarding() {
  const [tab, set] = useState('Sign up'),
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
    [otp, setOtp] = useState(''),
    [recipient, setRecipient] = useState(''),
    [ticket, setTicket] = useState(''),
    [sent, S] = useState(false)
  const { setUser, notice } = useSession()
  const [recovering, recover] = useState(false)
  const signup = tab === 'Sign up'
  function resetVerification() {
    setOtp('')
    setRecipient('')
    setTicket('')
  }
  async function requestCode() {
    const address = email.trim().toLowerCase()
    await api.sendCode(address)
    setRecipient(address)
    setOtp('')
    notice('Check your inbox for a six-digit code.')
  }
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
          ...(signup ? { ticket } : { invite_code: code.trim() }),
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
  if (recovering) return <PasswordReset initial={email} close={(address, changed) => {
    E(address)
    P('')
    recover(false)
    if (changed) notice('Password changed. Sign in with your new password.')
  }} />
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
      <T>One community for students and professionals.</T>
      <Tabs items={['Sign up', 'Invite', 'Sign in']} value={apply ? 'Invite' : tab}
        on={(value) => { set(value); P(''); resetVerification() }} />
      {signup && !ticket ? (
        <Card bg={sand}>
          {recipient ? (
            <>
              <T b>Check your inbox</T>
              <T>Enter the code sent to {recipient}. It expires in 5 minutes.</T>
              <Field title="Verification code" value={otp} on={setOtp} maxLength={6}
                keyboardType="number-pad" autoComplete="one-time-code" />
              <Btn label="Verify email" disabled={!/^\d{6}$/.test(otp)} on={async () => {
                const result = await api.verifyCode(recipient, otp)
                E(recipient)
                setTicket(result.ticket)
                setOtp('')
              }} />
              <Btn label="Resend after 60 seconds" on={requestCode} />
              <Btn label="Change email" on={resetVerification} />
            </>
          ) : (
            <>
              <Field title="College or company email" value={email} on={E}
                autoComplete="email" keyboardType="email-address" autoCorrect={false} />
              <Btn label="Send verification code" disabled={!email.trim()} on={requestCode} />
              <T>Organization not listed? Use the Invite tab or ask a member to vouch for you.</T>
              <Btn label="Get vouched" on={() => set('Get vouched')} />
            </>
          )}
        </Card>
      ) : apply && sent ? (
        <Card bg={sand}>
          <T b>Request sent</T>
          <T>A member can share a code with you after approval.</T>
          <Btn label="Use invite" on={() => set('Invite')} />
        </Card>
      ) : (
        <>
          {!login && (
            <>
              {signup && (
                <Card bg={sand}>
                  <T b>Verified · {recipient}</T>
                  <T>Complete your profile within 15 minutes.</T>
                  <Btn label="Verify another email" on={resetVerification} />
                </Card>
              )}
              {tab === 'Invite' && <Btn label="Need a code? Get vouched" on={() => set('Get vouched')} />}
              {tab === 'Invite' && (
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
          {!signup && <Field
            title={login ? 'Email or handle' : 'Email'}
            value={email}
            on={E}
            autoComplete="email"
          />}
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
              autoComplete={login ? "current-password" : "new-password"}
              autoCorrect={false}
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
          {login && <Btn label="Forgot password?" on={() => {
            P('')
            recover(true)
          }} />}
        </>
      )}
    </Page>
  )
}
