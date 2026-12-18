import react from '@vitejs/plugin-react'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import route from './api/route.ts'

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

// 개발 서버에서도 /api/route (카카오 길찾기 프록시)를 쓴다. 배포에서는 Vercel 함수가 같은 파일을 돈다
const api: Plugin = {
  name: 'owly-api',
  apply: 'serve',
  configureServer(server) {
    process.env.KAKAO_REST_KEY ??= loadEnv('development', process.cwd(), '').KAKAO_REST_KEY
    server.middlewares.use('/api/route', (req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', async () => {
        // 카카오 연결이 끊기면 개발 서버째 죽지 않게 502로 답한다 (앱은 추정 경로로 넘어간다)
        try {
          const r = await route.fetch(new Request('http://local/api/route', { method: req.method, body: req.method === 'POST' ? body : undefined }))
          res.statusCode = r.status
          res.setHeader('content-type', 'application/json')
          res.end(Buffer.from(await r.arrayBuffer()))
        } catch (e) {
          res.statusCode = 502
          res.end(String(e))
        }
      })
    })
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), feedback, api],
})
