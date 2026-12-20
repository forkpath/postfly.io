import type { CollabToken } from '@libs/asset-contract'
import type { CollabDenial, CollabSessionState } from '@libs/doc-schema/collab'

/**
 * What crosses between the document page (native) and the editor inside the web view. Everything
 * here has to survive being sent as JSON; this file imports types only, so the connection code
 * stays out of the native bundle.
 */

/** The answer to the editor asking for a collaboration token. Errors cannot cross as exceptions. */
export type DocTokenAnswer =
  | { ok: true; token: CollabToken }
  /** `status` is the HTTP status of the refusal, or null when the server could not be reached. */
  | { ok: false; status: number | null }

/** What the editor tells the page about the open document. */
export interface DocEditorReport {
  connection: CollabSessionState['connection']
  synced: boolean
  /** True once the copy kept on the phone has been read (or there is none to read). */
  localReady: boolean
  pendingChanges: boolean
  canEdit: boolean
  denied: CollabDenial | null
}

export interface DocEditorLabels {
  placeholder: string
  bold: string
  italic: string
  heading: string
  bulletList: string
  taskList: string
  quote: string
  undo: string
}

/** Colours of the app's current theme, so the text matches the page around it. */
export interface DocEditorColors {
  background: string
  foreground: string
  muted: string
  mutedForeground: string
  border: string
  primary: string
}

export type DocStatus = 'connecting' | 'saving' | 'saved' | 'offline'

/** The one-word state shown under the title, the same rule as on the web. */
export function docStatus(report: DocEditorReport | null): DocStatus {
  if (!report) return 'connecting'
  if (report.connection === 'offline') return 'offline'
  if (!report.synced) return 'connecting'
  return report.pendingChanges ? 'saving' : 'saved'
}
