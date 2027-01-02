/** Prints a new `PUSH_KEY` (`src/env.ts`), and nothing else, to be put straight in 1Password. */
import { newPair } from '../src/notify/web-push.ts'

process.stdout.write(await newPair())
