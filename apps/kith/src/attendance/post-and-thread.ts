import type { Env } from '../env.ts'
import { loadProjectionTarget } from '../projection/target.ts'
import { postAttendancePost } from './post.ts'
import { startSessionThread } from './thread.ts'

/**
 * The attendance post, sent once, and the thread that hangs off it. Send-only:
 * a re-run finds the recorded id and does nothing rather than posting again.
 */
export async function postAndThread(env: Env, sessionId: string): Promise<void> {
  const messageId = await postAttendancePost(env, sessionId)
  // No post, no thread to hang off it. The job re-runs, and a post that went up
  // but was not recorded heals on the next drain — at which point this runs too,
  // because the thread is started from the *recorded* id rather than from the
  // one this call returned.
  if (!messageId) return

  // Re-read: `postAttendancePost` has just written the message id, and the
  // thread hangs off it.
  const target = await loadProjectionTarget(env, sessionId)
  if (target) await startSessionThread(env, target)
}
