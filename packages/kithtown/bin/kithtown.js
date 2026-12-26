#!/usr/bin/env node
// `kithtown gates …` is the check runner and `kithtown rules …` the rules-text tool: each a block's own
// command, which reads process.argv.slice(2), so its arguments pass through untouched.
const tools = { gates: '../dist/gates/bin.js', rules: '../dist/rules/bin.js' }
const [tool, ...rest] = process.argv.slice(2)
const entry = tool !== undefined && Object.hasOwn(tools, tool) ? tools[tool] : undefined
if (entry === undefined) {
  console.error(`Usage: kithtown <${Object.keys(tools).join('|')}> [arguments]`)
  process.exit(tool === undefined || tool === '--help' || tool === '-h' ? 0 : 1)
}
process.argv = [process.argv[0] ?? 'node', process.argv[1] ?? 'kithtown', ...rest]
await import(entry)
