/** What the collaboration service needs to know about a document outside its text. */
export abstract class CollabDocumentRepository {
  /**
   * Records that the document's text was saved. Returns false when the document no longer exists,
   * so text of a document deleted mid-session is not written back.
   */
  abstract markSaved(input: { docId: string; organizationId: string; at: Date }): Promise<boolean>
}
