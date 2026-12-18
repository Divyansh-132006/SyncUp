import { Stack, usePathname } from 'expo-router'
import { Provider, useSession, stone, dark, go } from '@/lib/ui'
import { useEffect } from 'react'
import { pushAvailable } from '@/lib/push'
import { StatusBar } from 'expo-status-bar'

function Routes() {
  const { user, night } = useSession()
  const path = usePathname()
  const owner = user?.id
  useEffect(() => {
    if (!owner || !pushAvailable) return
    let active = true
    let remove: (() => void) | undefined
    void import('expo-notifications').then((push) => {
      if (!active) return
      // Never follow a URL or account identifier from a remote payload.
      const openInbox = () => {
        if (!active) return
        push.clearLastNotificationResponse()
        go('/notifications')
      }
      const subscription = push.addNotificationResponseReceivedListener(openInbox)
      remove = () => subscription.remove()
      if (push.getLastNotificationResponse()) openInbox()
    }).catch(() => {})
    return () => {
      active = false
      remove?.()
    }
  }, [owner])
  return (
    <>
      <StatusBar style={night || path === '/breaks' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'none',
          contentStyle: { backgroundColor: night ? dark : stone },
        }}
      >
        <Stack.Protected guard={!user}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={!!user}>
          {[
            'feed',
            'notifications',
            'create',
            'post/[id]',
            'circles/index',
            'circles/[slug]',
            'breaks',
            'chats/index',
            'chats/[userId]',
            'profile/index',
            'profile/edit',
            'profile/[id]',
            'settings',
          ].map((name) => (
            <Stack.Screen key={name} name={name} />
          ))}
        </Stack.Protected>
        <Stack.Screen name="index" />
      </Stack>
    </>
  )
}
export default function Layout() {
  return (
    <Provider>
      <Routes />
    </Provider>
  )
}
