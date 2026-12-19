/** A capture that has not reached the library yet: made while signed out, or while the server was unreachable. */
export interface PendingCapture {
  readonly id: string
  readonly filename: string
  readonly mime: string
  /** The file as read inside the page; null when the page could not read it. */
  readonly bytes: Blob | null
  /** Where the server can download the image instead, for a capture without `bytes`. */
  readonly imageUrl: string | null
  /** The page whose video the server is asked to download; absent on everything but a video capture. */
  readonly videoUrl?: string | null
  /** The page the image was on. */
  readonly sourceUrl: string | null
  readonly sourceTitle: string | null
  /** Epoch milliseconds. */
  readonly createdAt: number
}

/** Waiting captures, oldest first. They outlive the background worker and the browser session. */
export interface CaptureQueue {
  add(capture: PendingCapture): Promise<void>
  list(): Promise<PendingCapture[]>
  remove(id: string): Promise<void>
}

/** How many captures may wait. With images of up to 20 MB each this bounds the disk the queue can take. */
export const QUEUE_MAX_ITEMS = 20
/** A waiting capture is dropped after this long: the person never came back to sign in. */
export const QUEUE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

const DATABASE = 'postfly-captures'
const STORE = 'pending'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open the capture queue'))
  })
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode)
      const request = work(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(transaction.error ?? new Error('Capture queue transaction failed'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Capture queue transaction aborted'))
    })
  } finally {
    database.close()
  }
}

/**
 * The queue kept in the extension's IndexedDB. Extension storage (`storage.local`) holds JSON only
 * and is capped at 10 MB; IndexedDB keeps the image bytes as they are.
 */
export function createIndexedDbQueue(): CaptureQueue {
  return {
    add: async capture => void (await run('readwrite', store => store.put(capture))),
    list: async () => {
      const captures = await run<PendingCapture[]>('readonly', store => store.getAll())
      return captures.sort((a, b) => a.createdAt - b.createdAt)
    },
    remove: async id => void (await run('readwrite', store => store.delete(id)))
  }
}
