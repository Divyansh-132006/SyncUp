import Constants from 'expo-constants'
import { isDevice } from 'expo-device'
import * as Secure from 'expo-secure-store'
import { Platform } from 'react-native'
import { api, secureEndpoint } from './api'

const key = (id: string) => 'syncup.push.' + id
export const pushAvailable = Platform.OS !== 'web' && isDevice &&
  Constants.executionEnvironment !== 'storeClient' && secureEndpoint &&
  !!(Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId)

export async function registered(id: string) {
  return Platform.OS !== 'web' && !!(await Secure.getItemAsync(key(id)))
}

export async function disablePush(id: string) {
  if (Platform.OS === 'web') return
  const token = await Secure.getItemAsync(key(id))
  if (!token) return
  await api.pushDevice(token,false)
  await Secure.deleteItemAsync(key(id))
}

export async function enablePush(id: string) {
  if (!pushAvailable) throw Error('Use an installed mobile build with HTTPS and push credentials.')
  const push = await import('expo-notifications')
  if (Platform.OS === 'android') {
    await push.setNotificationChannelAsync('activity',{
      name:'SyncUp activity', importance:push.AndroidImportance.DEFAULT,
      lockscreenVisibility:push.AndroidNotificationVisibility.PRIVATE,
    })
  }
  const permission = await push.requestPermissionsAsync()
  if (!permission.granted) throw Error('Allow notifications in device settings first.')
  const {data} = await push.getExpoPushTokenAsync({
    projectId:Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId,
  })
  const previous = await Secure.getItemAsync(key(id))
  if (previous && previous !== data) await disablePush(id)
  await Secure.setItemAsync(key(id),data)
  try { await api.pushDevice(data,true) }
  catch (e) {
    if (previous !== data) await Secure.deleteItemAsync(key(id))
    throw e
  }
}
