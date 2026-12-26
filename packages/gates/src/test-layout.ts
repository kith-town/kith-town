import type { CheckContext, CheckSpec } from './registry'
import type { GateEntry } from './repo'
import { builtinCheck, listedPaths, report, workspaces } from './repo'
import { assertScanFloor } from './scan'

/** How `testLayout` reads the tree. */
export interface TestLayoutOptions extends GateEntry {
  /** The scan floor: fewer test files than this fails (see `assertScanFloor`). */
  readonly floor: number
  /** The folder every test sits in. Default `__tests__`. */
  readonly testDir?: string
  /**
   * The one `test` script every workspace that has one runs (the workspaces the root
   * `package.json` declares). Absent: scripts are not checked.
   */
  readonly script?: string
  /** The files to read; `git ls-files` (tracked and new) by default. */
  readonly paths?: (root: string) => readonly string[]
}

/** The files `bun test` runs by default, whatever the repo calls a test. */
export const BUN_TEST_FILES: RegExp =
  /(\.test|_test|\.spec|_spec)\.(js|jsx|ts|tsx|mjs|cjs|mts|cts)$/

/** What a test file is called. */
const TEST_FILE = /\.test\.tsx?$/

/** Every test-layout problem in `paths`, and in the workspaces' `scripts`, one per line. */
export function testLayoutProblems(
  paths: readonly string[],
  scripts: readonly { dir: string; script: string | undefined }[],
  options: Pick<TestLayoutOptions, 'testDir' | 'script'> = {}
): string[] {
  const testDir = options.testDir ?? '__tests__'
  return [
    ...paths
      .filter(path => TEST_FILE.test(path) && !path.split('/').includes(testDir))
      .map(path => `${path} is outside a ${testDir}/ directory`),
    ...paths
      .filter(path => BUN_TEST_FILES.test(path) && !TEST_FILE.test(path))
      .map(path => `${path} is a file bun test runs; name it to match ${TEST_FILE}`),
    ...(options.script === undefined
      ? []
      : scripts
          .filter(({ script }) => script !== undefined && script !== options.script)
          .map(({ dir, script }) => `${dir}/package.json's test script is "${script}"`))
  ]
}

/** Runs the test-layout gate at `context.root`. */
export function runTestLayout(context: CheckContext, options: TestLayoutOptions): number {
  const paths = (options.paths ?? listedPaths)(context.root)
  const tests = paths.filter(path => TEST_FILE.test(path))
  assertScanFloor('test-layout', tests.length, options.floor)
  const scripts = workspaces(context.root).map(({ dir, manifest }) => ({
    dir,
    script: manifest.scripts?.test
  }))
  const testDir = options.testDir ?? '__tests__'
  return report(
    context,
    'test-layout',
    testLayoutProblems(paths, scripts, options),
    `${tests.length} test files sit in ${testDir}/` +
      (options.script === undefined
        ? ''
        : `; ${scripts.length} workspaces test with \`${options.script}\``)
  )
}

/**
 * One test layout and one test script: every test file sits in a `__tests__/` folder, no file
 * `bun test` runs goes by another name, and (with `script`) every workspace tests the same way.
 */
export function testLayout(options: TestLayoutOptions): CheckSpec {
  const testDir = options.testDir ?? '__tests__'
  return builtinCheck(
    {
      id: 'test-layout',
      guards:
        `every test file sits in a ${testDir}/ directory` +
        (options.script === undefined ? '' : '; every workspace has the one test script'),
      fix:
        `git mv the test into a ${testDir}/ beside its subject (deepen its relative paths)` +
        (options.script === undefined
          ? ''
          : "; set the workspace's test script to the one in gates.config.ts")
    },
    options,
    context => runTestLayout(context, options)
  )
}
