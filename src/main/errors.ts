import type { ErrorCode } from '@shared/types'

export class DriveError extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode = 'UNKNOWN'
  ) {
    super(message)
    this.name = 'DriveError'
  }
}
