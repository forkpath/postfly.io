import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common'
import type { Response } from 'express'

import { Catch } from '@nestjs/common'

import { ContentError } from '~/domain/content/content.error'

const STATUS_BY_CODE = { invalid: 400, not_found: 404, forbidden: 403, conflict: 409 } as const

@Catch(ContentError)
export class ContentFilter implements ExceptionFilter<ContentError> {
  catch(error: ContentError, host: ArgumentsHost) {
    const status = STATUS_BY_CODE[error.code]
    host.switchToHttp().getResponse<Response>().status(status).json({ code: status, msg: error.message, data: null })
  }
}
