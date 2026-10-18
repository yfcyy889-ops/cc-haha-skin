// Entry point for the Windows launcher (and any other launcher): run the
// manager unconditionally. main.ts only runs by itself when it is the file
// Node was asked to start, which a short (8.3) or differently cased path on
// Windows could fail to match — and then nothing would open at all.
import { EXIT, main } from './main.ts'

main().then(
  code => { process.exitCode = code; setTimeout(() => process.exit(code), 200) },
  error => { console.error(error); process.exit(EXIT.failed) },
)
