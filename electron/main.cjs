const { app, BrowserWindow, ipcMain } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const { resolveWatchoutTarget } = require('./watchout-proxy.cjs')
const { handleResolveHostnameRequest } = require('../hostname-resolver.cjs')
const HOST = '127.0.0.1'

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

let server = null
let appUrl = ''
let mainWindow = null

const STORAGE_FILE = 'app-config.json'

const getStoragePath = () => path.join(app.getPath('userData'), STORAGE_FILE)

const readStorageFile = () => {
  try {
    const filePath = getStoragePath()
    if (!fs.existsSync(filePath)) {
      return null
    }
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

const writeStorageFile = (data) => {
  const filePath = getStoragePath()
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8')
}

const getDistPath = () =>
  app.isPackaged ? path.join(app.getAppPath(), 'dist') : path.join(__dirname, '..', 'dist')

const getMimeType = (filePath) => MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'

const readBody = (request) =>
  new Promise((resolve, reject) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => resolve(Buffer.concat(chunks)))
    request.on('error', reject)
  })

const proxyToWatchout = async (request, response) => {
  const requestUrl = new URL(request.url ?? '/', `http://${HOST}`)
  const target = resolveWatchoutTarget(requestUrl)

  if (!target) {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('Invalid Watchout proxy path. Use /api/proxy/{host}/...')
    return
  }

  const headers = { ...request.headers }
  delete headers.host
  delete headers.connection

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
  const body = hasBody ? await readBody(request) : undefined

  let upstream
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: body?.length ? body : undefined,
    })
  } catch (error) {
    response.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end(`Watchout API unreachable (${target}): ${error.message}`)
    return
  }

  const responseHeaders = {}
  upstream.headers.forEach((value, key) => {
    if (key === 'transfer-encoding') return
    responseHeaders[key] = value
  })

  const payload = Buffer.from(await upstream.arrayBuffer())
  response.writeHead(upstream.status, responseHeaders)
  response.end(payload)
}

const serveStatic = (request, response, distPath) => {
  const requestUrl = new URL(request.url ?? '/', `http://${HOST}`)
  let relativePath = decodeURIComponent(requestUrl.pathname).replace(/^\/+/, '')
  if (!relativePath) relativePath = 'index.html'

  let filePath = path.join(distPath, relativePath)
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distPath, 'index.html')
  }

  if (!fs.existsSync(filePath)) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('Not found')
    return
  }

  response.writeHead(200, { 'Content-Type': getMimeType(filePath) })
  fs.createReadStream(filePath).pipe(response)
}

const startLocalServer = (distPath) =>
  new Promise((resolve, reject) => {
    const instance = http.createServer((request, response) => {
      const requestUrl = new URL(request.url ?? '/', `http://${HOST}`)
      const pathname = requestUrl.pathname
      if (pathname === '/api/resolve-hostname') {
        handleResolveHostnameRequest(requestUrl, response).catch((error) => {
          response.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
          response.end(JSON.stringify({ error: error.message }))
        })
        return
      }
      if (pathname.startsWith('/api/proxy/')) {
        proxyToWatchout(request, response).catch((error) => {
          response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
          response.end(error.message)
        })
        return
      }
      serveStatic(request, response, distPath)
    })

    instance.listen(0, HOST, () => {
      const address = instance.address()
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to bind local server'))
        return
      }
      server = instance
      appUrl = `http://${HOST}:${address.port}/`
      resolve(appUrl)
    })

    instance.on('error', reject)
  })

const createMainWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Watchout|Erizos Templates',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  mainWindow.loadURL(appUrl)

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

const shutdown = () => {
  if (server) {
    server.close()
    server = null
  }
}

ipcMain.handle('storage:read', () => readStorageFile())

ipcMain.handle('storage:write', (_event, data) => {
  writeStorageFile(data)
  return true
})

app.whenReady().then(async () => {
  const distPath = getDistPath()
  if (!fs.existsSync(path.join(distPath, 'index.html'))) {
    console.error(`Missing build output at ${distPath}. Run "npm run build" first.`)
    app.quit()
    return
  }

  await startLocalServer(distPath)
  createMainWindow()
})

app.on('window-all-closed', () => {
  shutdown()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', shutdown)

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && appUrl) {
    createMainWindow()
  }
})
