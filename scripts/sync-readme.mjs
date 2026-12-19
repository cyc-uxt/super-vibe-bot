// GitHub prefers .github/README.md. Keep the root README short for DSH.
import { readFileSync, writeFileSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export function homepage() {
  const guide = readFileSync(new URL('../docs/guide/README.md', import.meta.url), 'utf8')
  const body = guide.replace(/(\]\(|(?:href|src)=")([^"\s)]+)/g, (match, prefix, link) => {
    if (/^(?:[a-z]+:|\/|#)/i.test(link)) return match
    const target = posix.join('docs/guide', link)
    return prefix + posix.relative('.github', target)
  })
  return '<!-- Generated from docs/guide/README.md with node scripts/sync-readme.mjs -->\n\n' + body
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('../.github/README.md', import.meta.url), homepage())
}
