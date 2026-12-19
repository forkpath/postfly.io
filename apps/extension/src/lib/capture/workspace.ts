import { resolveWorkspace } from '@libs/api-client'

import { authClient } from '~/lib/auth'
import { getAuthToken } from '~/lib/auth/token'

import { productText } from './messages'
import { SignedOutError } from './upload-outcome'

interface SessionAnswer {
  readonly session?: { readonly activeOrganizationId?: string | null }
  readonly user?: { readonly name?: string | null }
}

const readSession = async () => (await authClient.getSession()) as unknown as SessionAnswer | null

const workspaceClient = {
  listOrganizations: async () =>
    ((await authClient.organization.list({})) as unknown as Array<{ id: string }> | null) ?? [],
  activeOrganizationId: async () => (await readSession())?.session?.activeOrganizationId ?? null,
  setActive: (organizationId: string) => authClient.organization.setActive({ organizationId }),
  create: async (input: { name: string; slug: string }) =>
    (await authClient.organization.create(input)) as unknown as { id: string }
}

let known: { readonly token: string; readonly organizationId: string } | null = null

/**
 * The workspace captures go to: the same one the web app would open (the session's active
 * workspace, else the first one, else a new personal workspace). Remembered for as long as the
 * background worker lives and the session stays the same.
 */
export async function currentOrganizationId(): Promise<string> {
  const token = await getAuthToken()
  if (!token) throw new SignedOutError()
  if (known?.token === token) return known.organizationId

  const session = await readSession()
  if (!session?.user) throw new SignedOutError()
  const name = session.user.name?.trim()
  const { organizationId } = await resolveWorkspace(workspaceClient, {
    name: name ? await productText('workspace.defaultName', { name }) : await productText('workspace.fallbackName')
  })
  known = { token, organizationId }
  return organizationId
}
