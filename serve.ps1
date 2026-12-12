param(
  [int]$Port = 8080,
  [switch]$NoBrowser
)

$Root = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path))
$Prefix = "http://localhost:$Port/"

$MimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".ico"  = "image/x-icon"
}

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

Write-Host "AeroPulse Urban Air Quality Assistant running at $Prefix"
Write-Host "Press Ctrl+C to stop."

if (-not $NoBrowser) {
  try {
    Start-Process $Prefix
  } catch {}
}

try {
  while ($Listener.IsListening) {
    $Context = $Listener.GetContext()
    $RelPath = $Context.Request.Url.AbsolutePath.TrimStart('/')
    if ([string]::IsNullOrWhiteSpace($RelPath)) {
      $RelPath = "index.html"
    }

    $CandidatePath = [System.IO.Path]::GetFullPath((Join-Path $Root ($RelPath -replace '/', '\')))
    $IsInsideRoot = $CandidatePath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase)

    if ($IsInsideRoot -and (Test-Path $CandidatePath) -and -not (Get-Item $CandidatePath).PSIsContainer) {
      $Ext = [System.IO.Path]::GetExtension($CandidatePath).ToLowerInvariant()
      $ContentType = $MimeTypes[$Ext]
      if (-not $ContentType) { $ContentType = "application/octet-stream" }
      $Bytes = [System.IO.File]::ReadAllBytes($CandidatePath)
      $Context.Response.StatusCode = 200
      $Context.Response.ContentType = $ContentType
      $Context.Response.ContentLength64 = $Bytes.Length
      $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    } else {
      $Context.Response.StatusCode = 404
      $NotFound = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
      $Context.Response.OutputStream.Write($NotFound, 0, $NotFound.Length)
    }
    $Context.Response.OutputStream.Close()
  }
} finally {
  $Listener.Stop()
}
