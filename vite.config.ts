import react from '@vitejs/plugin-react'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// 피드백 모드 저장소. 개발 서버에서만 켜진다 (배포 빌드에는 없음). 화면: /feedback.html
const FILE = 'feedback/comments.json'
const feedback: Plugin = {
  name: 'owly-feedback',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__fb', (req, res) => {
      if (req.method === 'POST') {
        let body = ''
        req.on('data', (c) => (body += c))
        req.on('end', () => {
          mkdirSync('feedback', { recursive: true })
          writeFileSync(FILE, JSON.stringify(JSON.parse(body), null, 2))
          res.end('ok')
        })
        return
      }
      res.setHeader('content-type', 'application/json')
      try {
        res.end(readFileSync(FILE))
      } catch {
        res.end('[]')
      }
    })
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), feedback],
})
