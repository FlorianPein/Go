// Shows docs/ at http://localhost:8000. Sends no special headers, like GitHub Pages.
const http = require('http')
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..', 'docs')
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.gz': 'application/gzip', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
}
const server = http.createServer((req, res) => {
  let file = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])))
  if (file.endsWith(path.sep)) file += 'index.html'
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    return res.writeHead(404).end('Not found')
  }
  res.writeHead(200, {'Content-Type': types[path.extname(file)] || 'application/octet-stream'})
  fs.createReadStream(file).pipe(res)
})
if (require.main === module) {
  const port = +process.env.PORT || 8000
  server.listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`))
}
module.exports = server
