param(
  [string]$Root = (Join-Path $PSScriptRoot 'app'),
  [int]$Port = 5175,
  [string]$WatchoutApi = 'http://127.0.0.1:3019'
)

$ErrorActionPreference = 'Stop'

$rootPath = (Resolve-Path $Root).Path
$prefix = "http://127.0.0.1:$Port/"
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($prefix)
$listener.Start()

$mimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.json' = 'application/json'
  '.ico'  = 'image/x-icon'
  '.png'  = 'image/png'
  '.woff' = 'font/woff'
  '.woff2'= 'font/woff2'
}

function Get-MimeType([string]$path) {
  $ext = [System.IO.Path]::GetExtension($path).ToLowerInvariant()
  if ($mimeTypes.ContainsKey($ext)) { return $mimeTypes[$ext] }
  return 'application/octet-stream'
}

function Send-Bytes([System.Net.HttpListenerResponse]$response, [byte[]]$bytes, [string]$contentType, [int]$statusCode = 200) {
  $response.StatusCode = $statusCode
  $response.ContentType = $contentType
  $response.ContentLength64 = $bytes.Length
  $response.OutputStream.Write($bytes, 0, $bytes.Length)
  $response.OutputStream.Close()
}

function Proxy-WatchoutApi([System.Net.HttpListenerContext]$context) {
  $request = $context.Request
  $response = $context.Response
  $path = $request.Url.AbsolutePath

  if ($path -notmatch '^/api/proxy/([^/]+)(/.*)?$') {
    $message = [System.Text.Encoding]::UTF8.GetBytes('Invalid Watchout proxy path. Use /api/proxy/{host}/...')
    Send-Bytes $response $message 'text/plain; charset=utf-8' 400
    return
  }

  $watchoutHost = [System.Uri]::UnescapeDataString($Matches[1])
  $apiPath = $Matches[2]
  if ([string]::IsNullOrEmpty($apiPath)) { $apiPath = '/' }
  $target = "http://${watchoutHost}:3019${apiPath}$($request.Url.Query)"

  $client = [System.Net.Http.HttpClient]::new()
  try {
    $proxyRequest = [System.Net.Http.HttpRequestMessage]::new($request.HttpMethod, $target)

    if ($request.HasEntityBody) {
      $reader = [System.IO.StreamReader]::new($request.InputStream, $request.ContentEncoding)
      $body = $reader.ReadToEnd()
      $reader.Close()
      if ($body.Length -gt 0) {
        $proxyRequest.Content = [System.Net.Http.StringContent]::new($body, [System.Text.Encoding]::UTF8, $request.ContentType)
      }
    }

    foreach ($headerName in $request.Headers.AllKeys) {
      if ($headerName -match '^(Host|Connection|Content-Length)$') { continue }
      if ($headerName -eq 'Content-Type' -and $request.HasEntityBody) { continue }
      $proxyRequest.Headers.TryAddWithoutValidation($headerName, $request.Headers[$headerName]) | Out-Null
    }

    $proxyResponse = $client.SendAsync($proxyRequest).GetAwaiter().GetResult()
    $response.StatusCode = [int]$proxyResponse.StatusCode
    foreach ($header in $proxyResponse.Headers) {
      $response.Headers[$header.Key] = $header.Value
    }
    foreach ($header in $proxyResponse.Content.Headers) {
      if ($header.Key -eq 'Content-Type') {
        $response.ContentType = ($header.Value | Select-Object -First 1)
      } else {
        $response.Headers[$header.Key] = $header.Value
      }
    }
    $bytes = $proxyResponse.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    $response.ContentLength64 = $bytes.Length
    $response.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch {
    $message = [System.Text.Encoding]::UTF8.GetBytes($_.Exception.Message)
    Send-Bytes $response $message 'text/plain; charset=utf-8' 502
    return
  } finally {
    $client.Dispose()
  }

  $response.OutputStream.Close()
}

Write-Host "Watchout Erizos Bridge (portable)"
Write-Host "  UI:      $prefix"
Write-Host "  API:     ${prefix}api -> $WatchoutApi"
Write-Host "  Folder:  $rootPath"
Write-Host ""
Write-Host "Press Ctrl+C to stop."

Start-Process $prefix | Out-Null

while ($listener.IsListening) {
  $context = $listener.GetContext()
  $request = $context.Request
  $response = $context.Response

  try {
    if ($request.Url.AbsolutePath.StartsWith('/api/proxy/', [System.StringComparison]::OrdinalIgnoreCase)) {
      Proxy-WatchoutApi $context
      continue
    }

    $relativePath = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath).TrimStart('/')
    if ([string]::IsNullOrWhiteSpace($relativePath)) {
      $relativePath = 'index.html'
    }

    $filePath = Join-Path $rootPath ($relativePath -replace '/', [System.IO.Path]::DirectorySeparatorChar)
    if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
      $filePath = Join-Path $rootPath 'index.html'
    }

    if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
      Send-Bytes $response ([System.Text.Encoding]::UTF8.GetBytes('Not found')) 'text/plain; charset=utf-8' 404
      continue
    }

    $bytes = [System.IO.File]::ReadAllBytes($filePath)
    Send-Bytes $response $bytes (Get-MimeType $filePath)
  } catch {
    $message = [System.Text.Encoding]::UTF8.GetBytes($_.Exception.Message)
    Send-Bytes $response $message 'text/plain; charset=utf-8' 500
  }
}
