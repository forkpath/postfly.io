/** Tells the rest of the platform that the stored text of a document changed. */
export abstract class DocChangeAnnouncer {
  /** `userId` is the last person whose edit was saved, when the collaboration service knows. */
  abstract docChanged(input: { docId: string; organizationId: string; userId: string | null }): Promise<void>
}
