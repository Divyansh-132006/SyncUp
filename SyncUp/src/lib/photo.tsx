import { useState } from 'react'
import { Platform, View, ActivityIndicator } from 'react-native'
import { Image } from 'expo-image'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import * as Picker from 'expo-image-picker'
import { Camera, ImagePlus, X } from 'lucide-react-native'
import { api } from './api'
import {
  Btn,
  T,
  Row,
  useSession,
  amber,
  green,
  rust,
  sand,
  border,
  usePhoto,
} from './ui'

type Draft = { uri: string; base64: string; url?: string }
export function useSelection(avatar = false, original?: string | null) {
  const { prefs } = useSession()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [removed, remove] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  async function pick(camera: boolean) {
    if (busy) return
    setError('')
    setBusy('Preparing photo…')
    try {
      if (Platform.OS !== 'web') {
        const access = camera
          ? await Picker.requestCameraPermissionsAsync()
          : await Picker.requestMediaLibraryPermissionsAsync()
        if (!access.granted)
          throw Error(
            (camera ? 'Camera' : 'Photo') +
              ' access denied. Allow access in device settings.',
          )
      }
      const options: Picker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        quality: 1,
      }
      const result = camera
        ? await Picker.launchCameraAsync(options)
        : await Picker.launchImageLibraryAsync(options)
      if (result.canceled) return
      const asset = result.assets[0]
      if (
        asset.mimeType &&
        !/^image\/(png|jpe?g|webp|heic|heif)$/i.test(asset.mimeType)
      )
        throw Error('Choose a JPEG, PNG, WebP or HEIC photo.')
      const limit = avatar
        ? prefs.low_data_mode
          ? 256
          : 512
        : prefs.low_data_mode
          ? 800
          : prefs.compress_images
            ? 1440
            : 2048
      const job = ImageManipulator.manipulate(asset.uri)
      if (Math.max(asset.width, asset.height) > limit)
        job.resize(
          asset.width > asset.height ? { width: limit } : { height: limit },
        )
      const pixels = await job.renderAsync()
      const output = await pixels.saveAsync({
        format: SaveFormat.JPEG,
        compress: prefs.low_data_mode ? 0.58 : prefs.compress_images ? 0.8 : 1,
        base64: true,
      })
      if (!output.base64 || output.base64.length > 4 * Math.floor(5242880 / 3))
        throw Error(
          'Photo exceeds 5 MiB. Try a smaller image or turn on compression.',
        )
      setDraft({ uri: output.uri, base64: output.base64 })
      remove(false)
    } catch (e) {
      const message = (e as Error).message || ''
      setError(
        /^(Camera|Photo|Choose)/.test(message)
          ? message
          : 'Could not read this photo. Check permissions or try a JPEG or PNG.',
      )
    } finally {
      setBusy('')
    }
  }
  async function upload() {
    if (!draft) return removed ? null : undefined
    if (draft.url) return draft.url
    setBusy('Uploading photo…')
    setError('')
    try {
      const { url } = await api.upload(draft.base64)
      setDraft({ ...draft, url })
      return url
    } catch (e) {
      const message = 'Upload failed. ' + (e as Error).message
      setError(message)
      throw Error(message)
    } finally {
      setBusy('')
    }
  }
  const hasImage = !!draft || (!removed && !!original)
  const controls = (
    <View style={{ gap: 10 }}>
      {draft && !avatar && <Frame key={draft.uri} uri={draft.uri} />}
      <Row wrap>
        <Btn
          small
          disabled={!!busy}
          icon={ImagePlus}
          bg={amber}
          label="Gallery"
          on={() => pick(false)}
        />
        <Btn
          small
          disabled={!!busy}
          icon={Camera}
          label="Camera"
          on={() => pick(true)}
        />
        {hasImage && (
          <Btn
            small
            disabled={!!busy}
            icon={X}
            label="Remove"
            on={() => {
              setDraft(null)
              remove(true)
              setError('')
            }}
          />
        )}
      </Row>
      {!!busy && (
        <Row>
          <ActivityIndicator color={green} />
          <T size={13}>{busy}</T>
        </Row>
      )}
      {!!error && (
        <T color={rust} size={13}>
          {error}
        </T>
      )}
    </View>
  )
  return {
    controls,
    busy: !!busy,
    upload,
    hasImage,
    preview: draft?.uri,
    existing: removed ? null : original,
  }
}

export function Frame({ uri }: { uri: string }) {
  const [status, set] = useState<'loading' | 'ready' | 'error'>('loading')
  return (
    <View
      style={{
        ...border,
        backgroundColor: sand,
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      {status === 'error' ? (
        <T center>Image unavailable</T>
      ) : (
        <>
          <Image
            source={{ uri }}
            cachePolicy="none"
            contentFit="contain"
            style={{ width: '100%', height: 230 }}
            onLoad={() => set('ready')}
            onError={() => set('error')}
          />
          {status === 'loading' && (
            <ActivityIndicator
              color={green}
              style={{ position: 'absolute', alignSelf: 'center', top: 100 }}
            />
          )}
        </>
      )}
    </View>
  )
}

export function UploadedPhoto({ url }: { url: string }) {
  const { prefs } = useSession()
  const [allow, set] = useState(false)
  const visible = allow || !prefs.low_data_mode
  const { uri, error, retry } = usePhoto(visible ? url : null)
  if (!visible) return <Btn small label="Load photo" on={() => set(true)} />
  if (error) return <Btn small label="Photo unavailable · Retry" on={retry} />
  return uri ? <Frame uri={uri} /> : <ActivityIndicator color={green} />
}
