/**
 * 内容接口全部挂在组织（工作区）下。个人创作者注册后可能还没有任何组织，
 * 这里在进入产品界面时把「当前工作区」确定下来：
 * 1. 会话里的活跃组织仍然有效 → 直接用；
 * 2. 否则用已加入的第一个组织，并设为活跃；
 * 3. 一个组织都没有 → 建一个个人工作区。
 */
export interface WorkspaceClient {
  listOrganizations(): Promise<ReadonlyArray<{ id: string }>>
  activeOrganizationId(): Promise<string | null>
  setActive(organizationId: string): Promise<unknown>
  create(input: { name: string; slug: string }): Promise<{ id: string }>
}

export interface Workspace {
  organizationId: string
  created: boolean
}

export function workspaceSlug(random: () => string = () => crypto.randomUUID()): string {
  return `ws-${random().replace(/-/g, '').slice(0, 12)}`
}

export async function resolveWorkspace(
  client: WorkspaceClient,
  options: { name: string; slug?: string }
): Promise<Workspace> {
  const [organizations, activeId] = await Promise.all([client.listOrganizations(), client.activeOrganizationId()])
  if (activeId && organizations.some(organization => organization.id === activeId)) {
    return { organizationId: activeId, created: false }
  }
  const [first] = organizations
  if (first) {
    await client.setActive(first.id)
    return { organizationId: first.id, created: false }
  }
  const created = await client.create({ name: options.name, slug: options.slug ?? workspaceSlug() })
  await client.setActive(created.id)
  return { organizationId: created.id, created: true }
}
