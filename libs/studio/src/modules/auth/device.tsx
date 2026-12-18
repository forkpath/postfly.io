import type { DeviceDecision, DeviceRequestState } from './lib/device'

import { useMutation, useQuery } from '@tanstack/react-query'

import { useTranslation } from '@libs/i18n'
import { Button } from '@libs/ui-web'

import { authClient } from '../../lib/auth/client'
import { AuthHeader } from './layout/header'
import { decideDeviceCode, reviewDeviceCode } from './lib/device'

interface DeviceApprovalPageProps {
  /** The code the extension shows, taken from the address. */
  readonly userCode: string
}

const OUTCOME: Record<DeviceDecision, DeviceRequestState> = { approve: 'approved', deny: 'denied' }

/**
 * Where a signed-in person lets the browser extension sign in. The extension opens this page with
 * its code; approving gives the extension a session of its own, listed under security settings.
 */
export const DeviceApprovalPage = ({ userCode }: DeviceApprovalPageProps) => {
  const { t } = useTranslation('auth')
  const session = authClient.useSession() as unknown as { data?: { user?: { email?: string } } | null }
  const email = session.data?.user?.email

  const review = useQuery({
    queryKey: ['auth', 'device', userCode],
    queryFn: () => reviewDeviceCode(userCode),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity
  })
  const decide = useMutation<DeviceRequestState, Error, DeviceDecision>({
    mutationFn: async decision => {
      await decideDeviceCode(userCode, decision)
      return OUTCOME[decision]
    }
  })

  const state = decide.data ?? review.data

  if (state === undefined) {
    return (
      <p role="status" className="text-muted-foreground text-sm">
        {t('device.checking')}
      </p>
    )
  }
  if (state !== 'pending') {
    return (
      <div data-testid={`device-${state}`}>
        <AuthHeader title={t(`device.${state}.title`)} description={t(`device.${state}.description`)} />
      </div>
    )
  }

  return (
    <div data-testid="device-pending" className="flex flex-col gap-6">
      <AuthHeader title={t('device.title')} description={t('device.description')} />
      <dl className="rounded-md border p-4">
        <dt className="text-muted-foreground text-xs">{t('device.code')}</dt>
        <dd data-testid="device-code" className="mt-1 font-mono text-2xl tracking-widest">
          {userCode}
        </dd>
      </dl>
      {email && <p className="text-sm">{t('device.account', { email })}</p>}
      <p className="text-muted-foreground text-sm">{t('device.warning')}</p>
      {decide.isError && (
        <p role="alert" className="text-destructive text-sm">
          {t('device.failed')}
        </p>
      )}
      <div className="flex gap-3">
        <Button data-testid="device-approve" disabled={decide.isPending} onClick={() => decide.mutate('approve')}>
          {t('device.approve')}
        </Button>
        <Button
          data-testid="device-deny"
          variant="outline"
          disabled={decide.isPending}
          onClick={() => decide.mutate('deny')}
        >
          {t('device.deny')}
        </Button>
      </div>
    </div>
  )
}
