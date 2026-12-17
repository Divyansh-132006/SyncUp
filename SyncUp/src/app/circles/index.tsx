import { useState } from 'react'
import { ScrollView } from 'react-native'
import { Plus } from 'lucide-react-native'
import { api } from '@/lib/api'
import {
  Page,
  Row,
  Card,
  Box,
  T,
  Btn,
  Field,
  Avatar,
  Empty,
  amber,
  green,
  sand,
  go,
  useLoad,
} from '@/lib/ui'
export default function Circles() {
  const [query, Q] = useState(''),
    [show, S] = useState(false),
    [name, N] = useState(''),
    [slug, L] = useState(''),
    [desc, D] = useState('')
  const { data, state, reload } = useLoad(async () => {
    const [all, posts] = await Promise.all([
      api.circles(),
      api.posts('my_circles'),
    ])
    return { all, posts }
  })
  const results = data?.all.filter((c) =>
    [c.name, c.slug, c.description]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  const mine = data?.all.filter((c) => c.joined)
  return (
    <Page
      title="Circles"
      refresh={reload}
      right={
        <Btn small icon={Plus} label="Create" bg={amber} on={() => S(!show)} />
      }
    >
      {show && (
        <Card>
          <Field
            title="Circle name"
            value={name}
            on={(s) => {
              N(s)
              L(
                s
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, ''),
              )
            }}
            maxLength={100}
          />
          <Field title="Slug" value={slug} maxLength={80} on={L} />
          <Field title="Description" value={desc} maxLength={500} on={D} />
          <Btn
            bg={green}
            label="Create & join"
            on={async () => {
              const c = await api.circle(name, slug, desc || undefined)
              S(false)
              N('')
              D('')
              L('')
              go('/circles/' + c.slug)
            }}
          />
        </Card>
      )}
      <Field placeholder="Search by topic, name or slug" value={query} on={Q} />
      {state}
      {data && (
        <>
          <T b size={17}>
            My joined circles
          </T>
          {mine?.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <Row>
                {mine.map((c) => (
                  <Btn
                    bg={sand}
                    key={c.id}
                    label={c.name}
                    on={() => go('/circles/' + c.slug)}
                  />
                ))}
              </Row>
            </ScrollView>
          ) : (
            <Empty text="Join a circle to see its posts and board." />
          )}
          <T b size={20}>
            Discover circles
          </T>
          {!results?.length && (
            <Empty text="No matching circles. Create the first one." />
          )}
          {results?.map((c) => {
            const authors = (role: string) =>
              new Set(
                data.posts
                  .filter((p) => p.circle_id === c.id && p.role_type === role)
                  .map((p) => p.author_id),
              ).size
            return (
              <Card key={c.id}>
                <Row>
                  <Avatar name={c.name} bg={c.joined ? amber : sand} />
                  <Box>
                    <T b size={17}>
                      {c.name}
                    </T>
                    <T size={12}>/{c.slug}</T>
                  </Box>
                  <Btn
                    small
                    bg={c.joined ? sand : green}
                    label={c.joined ? 'Open' : '+ Join'}
                    on={async () => {
                      if (!c.joined) await api.membership(c)
                      go('/circles/' + c.slug)
                    }}
                  />
                </Row>
                {!!c.description && <T>{c.description}</T>}
                {c.joined && (
                  <T size={12} color={green}>
                    Recent authors · {authors('STUDENT')} students /{' '}
                    {authors('EMPLOYEE')} pros
                  </T>
                )}
              </Card>
            )
          })}
        </>
      )}
    </Page>
  )
}
