const WATCHOUT_API_PORT = 3019

const parseProxyRequestPath = (pathname) => {
  const match = pathname.match(/^\/api\/proxy\/([^/]+)(\/.*)?$/)
  if (!match) {
    return null
  }

  return {
    watchoutHost: decodeURIComponent(match[1]),
    apiPath: match[2] || '/',
  }
}

const resolveWatchoutTarget = (requestUrl) => {
  const parsed = parseProxyRequestPath(requestUrl.pathname)
  if (!parsed) {
    return null
  }

  return `http://${parsed.watchoutHost}:${WATCHOUT_API_PORT}${parsed.apiPath}${requestUrl.search}`
}

module.exports = {
  WATCHOUT_API_PORT,
  parseProxyRequestPath,
  resolveWatchoutTarget,
}
