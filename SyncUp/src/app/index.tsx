import { useSession } from '@/lib/ui'
import Onboarding from './onboarding'
import Feed from './feed'

// The root is also the fallback when a protected route becomes unavailable.
export default function Index() {
  return useSession().user ? <Feed /> : <Onboarding />
}
