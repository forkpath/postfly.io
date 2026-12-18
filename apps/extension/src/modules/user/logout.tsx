import { useMutation } from '@tanstack/react-query'

import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Icons } from '@libs/ui-web'

import { authClient, refreshSession } from '~/lib/auth'
import { clearAuthToken } from '~/lib/auth/token'

export const Logout = ({ className, ...props }: React.ComponentProps<'button'>) => {
  const { t } = useTranslation('auth')

  const signOut = useMutation({
    mutationKey: ['auth', 'signOut'],
    // Ends the extension's own session on the server, then forgets it here even when the server
    // could not be reached: a token left behind would keep the extension signed in.
    mutationFn: async () => {
      try {
        await authClient.signOut()
      } finally {
        await clearAuthToken()
        refreshSession()
      }
    }
  })

  return (
    <button
      className={cn('flex w-full cursor-pointer items-center gap-1.5 text-left', className)}
      onClick={() => signOut.mutate()}
      {...props}
    >
      <Icons.LogOut className="size-4" />
      {t('logout.cta')}
    </button>
  )
}
