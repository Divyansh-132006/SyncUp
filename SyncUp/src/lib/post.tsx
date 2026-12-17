import { Confirm, LinkActions } from './actions'
import { UploadedPhoto, Frame } from './photo'
import { useState, useEffect } from 'react'
import { Pressable } from 'react-native'
import {
  Ellipsis,
  ArrowBigUp,
  Bookmark,
  MessageCircle,
  Repeat2,
  Send,
} from 'lucide-react-native'
import { api, Post } from './api'
import {
  Avatar,
  Field,
  back,
  Badge,
  Box,
  Btn,
  Row,
  Card,
  T,
  ago,
  amber,
  green,
  sand,
  white,
  go,
  ping,
  useSession,
} from './ui'
function LinkedPhoto({ url }: { url: string }) {
  const { prefs } = useSession()
  const [allow, set] = useState(false)
  return prefs.low_data_mode && !allow ? (
    <Btn small label="Load linked image" on={() => set(true)} />
  ) : (
    <Frame uri={url} />
  )
}
export function PostCard({
  p,
  refresh,
  thread = false,
}: {
  p: Post
  refresh: () => void
  thread?: boolean
}) {
  const { prefs, change, user, notice } = useSession()
  const [menu, show] = useState(false),
    [draft, edit] = useState<string | null>(null)
  const saved = prefs.saved.includes(p.id),
    total = p.poll_options.reduce((n, o) => n + o.vote_count, 0)
  const open = () => go('/post/' + p.id)
  const image =
    !p.image_url && p.body.match(/(?:^|\n)\[image\] (https:\/\/\S+)$/)
  const text = image ? p.body.slice(0, image.index) : p.body
  const [closed, close] = useState(
    () => Date.parse(p.poll_closes_at) <= Date.now(),
  )
  useEffect(() => {
    if (!p.poll_closes_at || closed) return
    let timer: ReturnType<typeof setTimeout>
    function check() {
      const left = Date.parse(p.poll_closes_at) - Date.now()
      if (left <= 0) close(true)
      else timer = setTimeout(check, Math.min(left, 86400000))
    }
    check()
    return () => clearTimeout(timer)
  }, [p.poll_closes_at, closed])
  return (
    <Card>
      <Row>
        <Avatar
          url={p.avatar_url}
          name={p.display_name}
          bg={p.role_type === 'STUDENT' ? sand : amber}
        />
        <Box>
          <Pressable
            accessibilityRole="button"
            onPress={() => go('/profile/' + p.author_id)}
          >
            <T b>{p.display_name}</T>
          </Pressable>
          <T size={12}>
            @{p.handle} · {ago(p.created_at)}
          </T>
        </Box>
        <Badge role={p.role_type} />
        <Btn
          small
          icon={Ellipsis}
          hint="Post actions"
          on={() => {
            show(!menu)
            edit(null)
          }}
        />
      </Row>
      {menu && (
        <Card bg={sand}>
          <LinkActions path={'/post/' + p.id} />
          {user?.id === p.author_id && (
            <>
              {draft === null ? (
                <Btn small label="Edit post" on={() => edit(p.body)} />
              ) : (
                <>
                  <Field
                    title="Post text"
                    value={draft}
                    on={edit}
                    multiline
                    maxLength={400}
                  />
                  <Row>
                    <Btn small label="Cancel" on={() => edit(null)} />
                    <Btn
                      small
                      label="Save edit"
                      disabled={!draft.trim()}
                      bg={green}
                      on={async () => {
                        await api.editPost(p.id, draft)
                        edit(null)
                        show(false)
                        refresh()
                      }}
                    />
                  </Row>
                </>
              )}
              <Confirm
                label="Delete post"
                detail="This permanently deletes the post, its replies, votes and poll."
                action={async () => {
                  await api.deletePost(p.id)
                  change({
                    saved: prefs.saved.filter((x) => x !== p.id),
                    replies: prefs.replies.filter((x) => x !== p.id),
                  })
                  notice('Post deleted')
                  if (thread) back()
                  else refresh()
                }}
              />
            </>
          )}
        </Card>
      )}
      {!p.body && !p.repost_of_id && !p.image_url && !p.poll_question && (
        <T>Original post unavailable</T>
      )}
      {!!p.tag && (
        <T color={green} size={12} b>
          #{p.tag}
        </T>
      )}
      {!!text && (
        <Pressable disabled={thread} onPress={open}>
          <T size={16}>{text}</T>
        </Pressable>
      )}
      {image && <LinkedPhoto url={image[1]} />}
      {p.image_url && <UploadedPhoto url={p.image_url} />}
      {p.repost_of_id && (
        <Btn
          small
          label="View original post"
          icon={Repeat2}
          on={() => go('/post/' + p.repost_of_id)}
        />
      )}
      {!!p.poll_options.length && (
        <>
          {p.poll_question !== text && <T b>{p.poll_question}</T>}
          {p.poll_options.map((o) => (
            <Pressable
              key={o.id}
              disabled={closed}
              onPress={async () => {
                try {
                  await api.vote(p.id, o.id)
                  refresh()
                } catch (e) {
                  notice((e as Error).message)
                }
              }}
            >
              <Card
                bg={o.id === p.my_vote ? amber : sand}
                style={{ padding: 10, borderRadius: 10 }}
              >
                <Row>
                  <Box>
                    <T b={o.id === p.my_vote}>{o.label}</T>
                  </Box>
                  <T b>
                    {total ? Math.round((o.vote_count / total) * 100) : 0}%
                  </T>
                </Row>
              </Card>
            </Pressable>
          ))}
          <T size={12}>
            {total} votes ·{' '}
            {closed
              ? 'Closed'
              : 'Ends ' + new Date(p.poll_closes_at).toLocaleString()}
          </T>
        </>
      )}
      <Row wrap style={{ justifyContent: 'space-between' }}>
        <Btn
          small
          icon={ArrowBigUp}
          hint="Upvote"
          label={String(p.upvote_count)}
          bg={p.upvoted ? amber : white}
          on={async () => {
            await api.upvote(p.id)
            refresh()
          }}
        />
        <Btn
          small
          icon={MessageCircle}
          hint="Replies"
          label={String(p.reply_count)}
          on={thread ? refresh : open}
        />
        <Btn
          small
          icon={Repeat2}
          hint="Repost"
          on={async () => {
            await api.publish({
              repost_of_id: p.id,
              circle_id: p.circle_id || undefined,
            })
            notice('Reposted')
            refresh()
          }}
        />
        <Btn
          small
          icon={Bookmark}
          hint="Bookmark"
          bg={saved ? amber : white}
          on={() =>
            change({
              saved: saved
                ? prefs.saved.filter((x) => x !== p.id)
                : [p.id, ...prefs.saved],
            })
          }
        />
        {p.author_id !== user?.id && (
          <Btn
            small
            icon={Send}
            label="Ping"
            bg={green}
            on={() => ping(p.author_id, text)}
          />
        )}
      </Row>
    </Card>
  )
}
