import { useMutation } from '@tanstack/react-query'

import { toast } from 'sonner'

import { useTranslation } from '@libs/i18n'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Icons
} from '@libs/ui-web'

import {
  SettingsCard,
  SettingsCardDescription,
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsCardTitle
} from '../../../../common/components/layout/settings-card'
import { pathsConfig } from '../../../../config/paths'
import { user } from '../../lib/api'

export const DeleteAccount = () => {
  const { t } = useTranslation(['common', 'auth'])
  const deleteAccount = useMutation({
    ...user.mutations.delete.user,
    onSuccess: () => {
      toast.success(t('auth:account.delete.confirmation.success', { defaultValue: 'Account deleted' }))
    }
  })

  const handleDelete = () => {
    deleteAccount.mutate({ callbackURL: pathsConfig.index })
  }

  const isPending = deleteAccount.isPending

  return (
    <SettingsCard variant="destructive">
      <SettingsCardHeader>
        <SettingsCardTitle>{t('auth:account.delete.title', { defaultValue: 'Delete Account' })}</SettingsCardTitle>
        <SettingsCardDescription>
          {t('auth:account.delete.description', {
            defaultValue: 'Permanently delete your account and all associated data.'
          })}
        </SettingsCardDescription>
      </SettingsCardHeader>

      <SettingsCardFooter>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button size="sm" className="ml-auto" variant="destructive">
              {t('auth:account.delete.cta', { defaultValue: 'Delete Account' })}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('auth:account.delete.title', { defaultValue: 'Delete Account' })}</AlertDialogTitle>
              <AlertDialogDescription className="whitespace-pre-line">
                {t('auth:account.delete.disclaimer', {
                  defaultValue: 'This action cannot be undone. All your data will be permanently deleted.'
                })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDelete}
                disabled={isPending}
                className="bg-destructive text-white hover:bg-destructive/90"
              >
                {isPending ? (
                  <Icons.Loader2 className="size-4 animate-spin" />
                ) : (
                  t('auth:account.delete.cta', { defaultValue: 'Delete Account' })
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SettingsCardFooter>
    </SettingsCard>
  )
}
