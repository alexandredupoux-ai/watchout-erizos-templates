const dns = require('node:dns').promises

const isIpv4Address = (host) => {
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(host)) {
    return false
  }
  return host.split('.').every((octet) => {
    const value = Number(octet)
    return Number.isInteger(value) && value >= 0 && value <= 255
  })
}

const isIpv6Address = (host) => host.includes(':')

const isIpAddress = (host) => isIpv4Address(host) || isIpv6Address(host)

const normalizeHostInput = (host) => {
  const trimmed = host.trim()
  if (!trimmed) {
    return ''
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).hostname
    } catch {
      return trimmed
    }
  }
  return trimmed.replace(/^https?:\/\//i, '').split('/')[0]?.split(':')[0] ?? trimmed
}

const reverseResolveHostname = async (ip) => {
  try {
    const hostnames = await dns.reverse(ip)
    const match = hostnames.find((entry) => typeof entry === 'string' && entry.trim())
    if (!match) {
      return null
    }
    return match.replace(/\.$/, '').trim()
  } catch {
    return null
  }
}

const resolveHostnamePayload = async (hostInput) => {
  const host = normalizeHostInput(hostInput)
  if (!host) {
    return { hostname: null, source: 'unknown' }
  }

  if (!isIpAddress(host)) {
    return { hostname: host, source: 'input' }
  }

  const hostname = await reverseResolveHostname(host)
  return {
    hostname,
    source: hostname ? 'reverse-dns' : 'unknown',
  }
}

const writeJson = (response, statusCode, payload) => {
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(payload))
}

const handleResolveHostnameRequest = async (requestUrl, response) => {
  const host = requestUrl.searchParams.get('host')?.trim()
  if (!host) {
    writeJson(response, 400, { error: 'Missing host query parameter.' })
    return
  }

  try {
    const payload = await resolveHostnamePayload(host)
    writeJson(response, 200, payload)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Hostname resolution failed'
    writeJson(response, 500, { error: message })
  }
}

module.exports = {
  handleResolveHostnameRequest,
  isIpAddress,
  normalizeHostInput,
  resolveHostnamePayload,
  reverseResolveHostname,
}
