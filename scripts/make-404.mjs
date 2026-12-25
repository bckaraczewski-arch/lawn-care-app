// Writes dist/404.html: the demo app, plus a first step that passes links under app/ to the real app.
// Usage: node scripts/make-404.mjs <dist folder> <base path>
import { readFileSync, writeFileSync } from 'node:fs'

const [dist, base] = process.argv.slice(2)
const app = JSON.stringify(`${base}app/`)
const handOver = `<script>
      if (location.pathname.startsWith(${app})) {
        var rest = location.pathname.slice(${app}.length - 1) + location.search
        location.replace(${app} + '?to=' + encodeURIComponent(rest) + location.hash)
      }
    </script>
    `
const html = readFileSync(`${dist}/index.html`, 'utf8')
if (!html.includes('<meta charset')) throw new Error('index.html has no <meta charset> to insert before')
writeFileSync(`${dist}/404.html`, html.replace('<meta charset', () => `${handOver}<meta charset`))
