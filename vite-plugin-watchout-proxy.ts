import { createRequire } from 'node:module'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { WATCHOUT_API_PORT } from './src/watchoutApi'

const require = createRequire(import.meta.url)
const { handleResolveHostnameRequest } = require('./hostname-resolver.cjs')

const readRequestBody = (request: IncomingMessage) =>
  new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => resolve(Buffer.concat(chunks)))
    request.on('error', reject)
  })

const buildUpstreamHeaders = (request: IncomingMessage) => {
  const headers = new Headers()
  for (const [key, value] of Object.entries(request.headers)) {
    if (!value || key === 'host' || key === 'connection') {
      continue
    }
    if (Array.isArray(value)) {
      value.forEach((entry) => headers.append(key, entry))
    } else {
      headers.set(key, value)
    }
  }
  return headers
}

const proxyWatchoutRequest = async (request: IncomingMessage, response: ServerResponse) => {
  const url = request.url ?? ''
  const match = url.match(/^\/api\/proxy\/([^/]+)(\/[^?]*)?/)
  if (!match) {
    response.statusCode = 400
    response.end('Invalid Watchout proxy path. Use /api/proxy/{host}/...')
    return
  }

  const watchoutHost = decodeURIComponent(match[1])
  const apiPath = match[2] || '/'
  const queryIndex = url.indexOf('?')
  const query = queryIndex >= 0 ? url.slice(queryIndex) : ''
  const target = `http://${watchoutHost}:${WATCHOUT_API_PORT}${apiPath}${query}`

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
  const body = hasBody ? await readRequestBody(request) : undefined

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers: buildUpstreamHeaders(request),
      body: hasBody && body?.length ? body : undefined,
    })

    response.statusCode = upstream.status
    upstream.headers.forEach((value, key) => {
      if (key === 'transfer-encoding') {
        return
      }
      response.setHeader(key, value)
    })

    const payload = Buffer.from(await upstream.arrayBuffer())
    response.end(payload)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error'
    response.statusCode = 502
    response.setHeader('Content-Type', 'text/plain; charset=utf-8')
    response.end(`Watchout API unreachable (${target}): ${message}`)
  }
}

export const watchoutProxyPlugin = (): Plugin => ({
  name: 'watchout-proxy',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const url = request.url ?? ''
      const pathname = url.split('?')[0] ?? url

      if (pathname === '/api/resolve-hostname') {
        const requestUrl = new URL(url, 'http://localhost')
        void handleResolveHostnameRequest(requestUrl, response).catch((error) => {
          response.statusCode = 500
          response.setHeader('Content-Type', 'application/json; charset=utf-8')
          response.end(
            JSON.stringify({
              error: error instanceof Error ? error.message : 'Hostname resolution failed',
            }),
          )
        })
        return
      }

      if (!url.startsWith('/api/proxy/')) {
        next()
        return
      }

      void proxyWatchoutRequest(request, response).catch((error) => {
        response.statusCode = 500
        response.setHeader('Content-Type', 'text/plain; charset=utf-8')
        response.end(error instanceof Error ? error.message : 'Proxy error')
      })
    })
  },
})
