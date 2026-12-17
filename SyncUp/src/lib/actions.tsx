import { useState } from 'react'
import { Modal, View, Platform, Share } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { createURL } from 'expo-linking'
import { Copy, Share2 } from 'lucide-react-native'
import {
  Btn,
  Card,
  T,
  Row,
  Box,
  useSession,
  usePalette,
  rust,
  green,
} from './ui'

export function Confirm({
  label,
  detail,
  action,
  disabled = false,
  small = true,
  positive = false,
}: {
  label: string
  detail: string
  action: () => unknown
  disabled?: boolean
  small?: boolean
  positive?: boolean
}) {
  const [open, set] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  const { paper } = usePalette()
  return (
    <>
      <Btn
        small={small}
        disabled={disabled}
        bg={positive ? green : rust}
        label={label}
        on={() => {
          fail('')
          set(true)
        }}
      />
      <Modal
        visible={open}
        transparent
        animationType="none"
        onRequestClose={() => {
          if (!busy) set(false)
        }}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: paper,
            padding: 20,
            justifyContent: 'center',
          }}
        >
          <Card style={{ width: '100%', maxWidth: 460, alignSelf: 'center' }}>
            <T b size={22}>
              {label}?
            </T>
            <T>{detail}</T>
            {!!error && <T color={rust}>{error}</T>}
            <Btn
              disabled={busy}
              label={'Confirm ' + label.toLowerCase()}
              bg={positive ? green : rust}
              on={async () => {
                wait(true)
                try {
                  await action()
                  set(false)
                } catch (e) {
                  fail((e as Error).message)
                } finally {
                  wait(false)
                }
              }}
            />
            <Btn disabled={busy} label="Cancel" on={() => set(false)} />
          </Card>
        </View>
      </Modal>
    </>
  )
}

export function LinkActions({ path }: { path: string }) {
  const { notice } = useSession()
  function url() {
    return Platform.OS === 'web'
      ? window.location.origin + path
      : createURL(path)
  }
  async function copy() {
    await Clipboard.setStringAsync(url())
    notice('Link copied')
  }
  return (
    <Row wrap>
      <Box>
        <Btn small label="Copy link" icon={Copy} on={copy} />
      </Box>
      <Box>
        <Btn
          small
          label="Share"
          icon={Share2}
          on={async () => {
            if (Platform.OS === 'web') {
              if (navigator.share) await navigator.share({ url: url() })
              else await copy()
            } else await Share.share({ message: url() })
          }}
        />
      </Box>
    </Row>
  )
}
