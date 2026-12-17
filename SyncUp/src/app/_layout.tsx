import { Stack, usePathname } from 'expo-router'
import { Provider, useSession, stone, dark } from '@/lib/ui'
import { StatusBar } from 'expo-status-bar'

function Routes() {
  const { user, night } = useSession()
  const path = usePathname()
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
