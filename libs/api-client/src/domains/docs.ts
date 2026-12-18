import type { ApiClient } from '../lib/client'
import type {
  CollabToken,
  CreateDocCommentThreadReq,
  CreateDocReq,
  Doc,
  DocCommentThread,
  ImportDocReq,
  ListDocCommentThreadsRes,
  ListDocSnapshotsRes,
  SetDocMemberReq,
  UpdateDocReq
} from '@libs/asset-contract'

import {
  collabTokenSchema,
  createDocCommentReqSchema,
  createDocCommentThreadReqSchema,
  createDocReqSchema,
  docCommentThreadSchema,
  docSchema,
  importDocReqSchema,
  listDocCommentThreadsResSchema,
  listDocSnapshotsResSchema,
  setDocMemberReqSchema,
  updateDocCommentThreadReqSchema,
  updateDocReqSchema
} from '@libs/asset-contract'

import { createMutationWithParamsFactory, createQueryOptionsWithParams } from '../lib/queries/factory'
import { contentKeys } from './content'

/**
 * 富文本文档：谁能打开、能做什么，以及连接协作服务用的短效令牌。
 *
 * 文档是一种资产，标题、项目、标签和回收站走资产接口（同一个 id）；正文不经过这些接口，
 * 由编辑器通过协作连接读写。
 */
interface OrganizationScope {
  organizationId: string
}
type DocScope = OrganizationScope & { id: string }

const base = (organizationId: string) => `/organizations/${encodeURIComponent(organizationId)}/docs`

export const docKeys = {
  all: (organizationId: string) => [...contentKeys.organization(organizationId), 'docs'] as const,
  doc: (organizationId: string, id: string) => [...docKeys.all(organizationId), 'detail', id] as const,
  versions: (organizationId: string, id: string) => [...docKeys.all(organizationId), 'versions', id] as const,
  comments: (organizationId: string, id: string) => [...docKeys.all(organizationId), 'comments', id] as const
} as const

export const docRequests = {
  create: async (api: ApiClient, { organizationId, ...input }: OrganizationScope & CreateDocReq) =>
    docSchema.parse(await api.post<unknown>(base(organizationId), createDocReqSchema.parse(input))),
  /** 把 Markdown、TXT、HTML 文件的内容导入成一篇文档；文件本身不保留。 */
  import: async (api: ApiClient, { organizationId, ...input }: OrganizationScope & ImportDocReq) =>
    docSchema.parse(await api.post<unknown>(`${base(organizationId)}/import`, importDocReqSchema.parse(input))),
  get: async (api: ApiClient, { organizationId, id }: DocScope) =>
    docSchema.parse(await api.get<unknown>(`${base(organizationId)}/${id}`)),
  /** 保存过的版本，新的在前。保存和恢复不走这里：它们作用在打开着的文档上，经协作连接发出。 */
  versions: async (api: ApiClient, { organizationId, id }: DocScope) =>
    listDocSnapshotsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/${id}/versions`)),
  /** 文档上的评论线程，按开始时间排列，每个线程带着全部评论。 */
  comments: async (api: ApiClient, { organizationId, id }: DocScope) =>
    listDocCommentThreadsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/${id}/comments`)),
  /** 令牌 5 分钟有效，不缓存：每次连接或续期都重新取，拿到的是当下的角色。 */
  collabToken: async (api: ApiClient, { organizationId, id }: DocScope) =>
    collabTokenSchema.parse(await api.post<unknown>(`${base(organizationId)}/${id}/collab-token`))
}

export const docQueries = {
  doc: createQueryOptionsWithParams<Doc, Error, Doc, DocScope>((api, params) => ({
    queryKey: docKeys.doc(params.organizationId, params.id),
    queryFn: () => docRequests.get(api, params)
  })),
  comments: createQueryOptionsWithParams<ListDocCommentThreadsRes, Error, ListDocCommentThreadsRes, DocScope>(
    (api, params) => ({
      queryKey: docKeys.comments(params.organizationId, params.id),
      queryFn: () => docRequests.comments(api, params)
    })
  ),
  versions: createQueryOptionsWithParams<ListDocSnapshotsRes, Error, ListDocSnapshotsRes, DocScope>((api, params) => ({
    queryKey: docKeys.versions(params.organizationId, params.id),
    queryFn: () => docRequests.versions(api, params)
  }))
}

export const docMutations = {
  create: createMutationWithParamsFactory<Doc, Error, CreateDocReq, OrganizationScope>(
    (api, input, { organizationId }) => docRequests.create(api, { organizationId, ...input })
  ),
  import: createMutationWithParamsFactory<Doc, Error, ImportDocReq, OrganizationScope>(
    (api, input, { organizationId }) => docRequests.import(api, { organizationId, ...input })
  ),
  share: createMutationWithParamsFactory<Doc, Error, { id: string } & UpdateDocReq, OrganizationScope>(
    async (api, { id, ...data }, { organizationId }) =>
      docSchema.parse(await api.patch<unknown>(`${base(organizationId)}/${id}`, updateDocReqSchema.parse(data)))
  ),
  setMember: createMutationWithParamsFactory<
    Doc,
    Error,
    { id: string; userId: string } & SetDocMemberReq,
    OrganizationScope
  >(async (api, { id, userId, ...data }, { organizationId }) =>
    docSchema.parse(
      await api.put<unknown>(
        `${base(organizationId)}/${id}/members/${encodeURIComponent(userId)}`,
        setDocMemberReqSchema.parse(data)
      )
    )
  ),
  removeMember: createMutationWithParamsFactory<Doc, Error, { id: string; userId: string }, OrganizationScope>(
    async (api, { id, userId }, { organizationId }) =>
      docSchema.parse(await api.delete<unknown>(`${base(organizationId)}/${id}/members/${encodeURIComponent(userId)}`))
  )
}

const comments = ({ organizationId, id }: DocScope) => `${base(organizationId)}/${id}/comments`

/**
 * 评论线程。线程的 id 由客户端生成：同一个 id 要写进正文里标记这段文字的 mark，
 * 先建线程、再加标记，标记经协作连接同步给其他人。
 */
export const docCommentMutations = {
  start: createMutationWithParamsFactory<DocCommentThread, Error, CreateDocCommentThreadReq, DocScope>(
    async (api, input, scope) =>
      docCommentThreadSchema.parse(
        await api.post<unknown>(comments(scope), createDocCommentThreadReqSchema.parse(input))
      )
  ),
  reply: createMutationWithParamsFactory<DocCommentThread, Error, { threadId: string; body: string }, DocScope>(
    async (api, { threadId, ...data }, scope) =>
      docCommentThreadSchema.parse(
        await api.post<unknown>(`${comments(scope)}/${threadId}/replies`, createDocCommentReqSchema.parse(data))
      )
  ),
  setStatus: createMutationWithParamsFactory<
    DocCommentThread,
    Error,
    { threadId: string; status: DocCommentThread['status'] },
    DocScope
  >(async (api, { threadId, ...data }, scope) =>
    docCommentThreadSchema.parse(
      await api.patch<unknown>(`${comments(scope)}/${threadId}`, updateDocCommentThreadReqSchema.parse(data))
    )
  ),
  remove: createMutationWithParamsFactory<void, Error, { threadId: string }, DocScope>(
    async (api, { threadId }, scope) => {
      await api.delete<unknown>(`${comments(scope)}/${threadId}`)
    }
  )
}

export type { CollabToken }
