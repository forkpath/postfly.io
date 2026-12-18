import { z } from 'zod'

import { authClient } from '../../../lib/auth/client'

const reviewSchema = z.object({
  status: z.enum(['pending', 'approved', 'denied']),
  client_id: z.string().nullish()
})

export type DeviceDecision = 'approve' | 'deny'

/** What the approval page can show for a code. `invalid` covers unknown, expired and foreign codes. */
export type DeviceRequestState = 'pending' | 'approved' | 'denied' | 'invalid'

/**
 * Looks a code up for the signed-in person. The first signed-in look also claims the code, so a
 * code somebody else already opened comes back without a client and counts as invalid here.
 */
export async function reviewDeviceCode(userCode: string): Promise<DeviceRequestState> {
  try {
    const answer = await authClient.$fetch('/device', { method: 'GET', query: { user_code: userCode }, throw: true })
    const review = reviewSchema.parse(answer)
    return review.status === 'pending' && !review.client_id ? 'invalid' : review.status
  } catch {
    return 'invalid'
  }
}

export async function decideDeviceCode(userCode: string, decision: DeviceDecision): Promise<void> {
  await authClient.$fetch(`/device/${decision}`, { method: 'POST', body: { userCode }, throw: true })
}
