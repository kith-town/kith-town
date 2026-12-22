/**
 * Thrown by a job that can't be finished yet though nothing went wrong. The
 * drain tries it again after `seconds`, and it never counts as a failed try.
 */
export class NotYet extends Error {
  readonly seconds: number

  constructor(seconds: number, why: string) {
    super(why)
    this.name = 'NotYet'
    this.seconds = seconds
  }
}
