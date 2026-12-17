import { useState } from 'react'
import { useLocalSearchParams, router, Href } from 'expo-router'
import { ChartColumn } from 'lucide-react-native'
import { api } from '@/lib/api'
import { useSelection } from '@/lib/photo'
import {
  Page,
  Row,
  Box,
  Card,
  T,
  Btn,
  Field,
  Chips,
  amber,
  sand,
  rust,
  useLoad,
} from '@/lib/ui'
export default function Compose() {
  const { circle } = useLocalSearchParams<{ circle?: string }>()
  const { data, state } = useLoad(api.circles)
  const [aud, A] = useState(circle || 'Everyone'),
    [text, S] = useState(''),
    [tag, Tg] = useState(''),
    [question, Q] = useState(''),
    [poll, P] = useState(false),
    [options, O] = useState(['', '']),
    [hours, H] = useState('24')
  const photo = useSelection()
  const body = text.trim()
  const joined = data?.filter((c) => c.joined) || []
  return (
    <Page
      detail
      title="New post"
      footer={
        <Btn
          label="Publish post"
          bg={amber}
          disabled={
            !data ||
            body.length > 400 ||
            (!body && !poll && !photo.hasImage) ||
            photo.busy ||
            (poll && (!question.trim() || options.some((x) => !x.trim())))
          }
          on={async () => {
            const circle_id = joined.find((c) => c.slug === aud)?.id
            if (aud !== 'Everyone' && !circle_id)
              throw Error('Select a joined circle')
            const result = await api.publish({
              body: body || undefined,
              image_url: (await photo.upload()) || undefined,
              tag: tag.trim() || undefined,
              circle_id,
              ...(poll
                ? {
                    poll_question: question,
                    poll_options: options,
                    duration_hours: Number(hours),
                  }
                : {}),
            })
            router.replace(('/post/' + result.id) as Href)
          }}
        />
      }
    >
      {state}
      <T b>Audience</T>
      <Chips
        items={['Everyone', ...joined.map((c) => c.slug)]}
        value={aud}
        on={A}
      />
      <Field
        multiline
        maxLength={400}
        placeholder="Share a question, idea or small win…"
        value={text}
        on={S}
      />
      <Row wrap>
        <Btn
          small
          bg={poll ? amber : sand}
          icon={ChartColumn}
          label="Poll"
          on={() => P(!poll)}
        />
        <Box />
        <T color={body.length > 400 ? rust : undefined}>{body.length}/400</T>
      </Row>
      {photo.controls}
      {poll && (
        <Card>
          <Field
            title="Poll question"
            maxLength={400}
            value={question}
            on={Q}
          />
          {options.map((v, i) => (
            <Row key={i}>
              <Box>
                <Field
                  placeholder={'Option ' + (i + 1)}
                  value={v}
                  maxLength={120}
                  on={(s) => O(options.map((x, j) => (j === i ? s : x)))}
                />
              </Box>
              {options.length > 2 && (
                <Btn
                  small
                  label="Remove"
                  on={() => O(options.filter((_, j) => i !== j))}
                />
              )}
            </Row>
          ))}
          {options.length < 4 && (
            <Btn label="Add option" on={() => O([...options, ''])} />
          )}
          <T>Duration in hours</T>
          <Chips items={['1', '6', '24', '48']} value={hours} on={H} />
        </Card>
      )}
      <Field
        title="Topic tag"
        placeholder="Add one topic"
        maxLength={60}
        value={tag}
        on={(s) => Tg(s.replace(/^#/, ''))}
      />
      <Chips
        items={['Career', 'Study', 'Design', 'Advice']}
        value={tag}
        on={Tg}
      />
    </Page>
  )
}
