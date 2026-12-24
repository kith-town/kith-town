import { describe, expect, test } from 'bun:test'
import { REPORT_REASON_MAX, reportReason } from '@kithtown/core'

describe('report reasons', () => {
  test('trimmed, never empty, never too long', () => {
    expect(reportReason('  stolen art ')).toEqual({ reason: 'stolen art' })
    expect(reportReason('   ')).toEqual({ refusal: 'empty' })
    expect(reportReason('x'.repeat(REPORT_REASON_MAX + 1))).toEqual({ refusal: 'too-long' })
    expect(reportReason('abcd', 3)).toEqual({ refusal: 'too-long' })
  })
})
