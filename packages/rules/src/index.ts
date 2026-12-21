export type { BookSpec } from './books'
export { pickLatest } from './books'
export type { FindOptions } from './cli'
export { runFind, runManifest } from './cli'
export type {
  ExtractTarget,
  FindExtractOptions,
  Layer,
  ManifestFile,
  RulesManifest
} from './extract'
export {
  extractAll,
  extractPdf,
  extractRules,
  extractTargets,
  findExtractDir,
  LAYER_DIR,
  listFiles,
  manifestTargets,
  unlistedTarget
} from './extract'
export type { Hit, SearchText } from './find'
export {
  DEFAULT_CONTEXT,
  findHits,
  formatHit,
  joinBrokenHyphens,
  snippets,
  termPattern
} from './find'
export { collapseSpace, fold, joinWraps } from './fold'
export type { PageOptions } from './pages'
export { PAGE_MARKER, readPages, splitPages, withPageMarkers } from './pages'
export type {
  BuiltManifest,
  ManifestArea,
  ManifestConfig,
  ManifestEntry,
  OutlineItem,
  PdfReader
} from './manifest'
export {
  buildManifest,
  MANIFEST_CONFIG,
  MANIFEST_FILE,
  manifestProblems,
  parseOutline,
  POPPLER,
  readManifestConfig,
  renderManifest,
  tocMarkdown,
  writeManifest
} from './manifest'
