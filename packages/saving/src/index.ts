export type { BatchRefusal, BatchResult, BatchStore } from './batch'
export { applyBatch, OpOfAnother } from './batch'
export type { FieldChange, LogRow } from './history'
export { entityLog, takenBack } from './history'
export type { Aligned, Met, MeetRules } from './meet'
export { madeAgain, meet } from './meet'
export type { Clash, Path } from './merge'
export { clashesOf, merge3, valueAt, withValueAt } from './merge'
export { mergeText } from './merge-text'
export type {
  ApplyOp,
  Body,
  Op,
  OpInput,
  OpRefusal,
  OpResult,
  OpState,
  Unit,
  UnitRules
} from './op'
export {
  createApplyOp,
  diffBodies,
  fieldsOf,
  foldOps,
  isBookkeeping,
  isEmptyOp,
  patched,
  sameValue
} from './op'
export { GM_EDIT } from './wire'
