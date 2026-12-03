param([Parameter(Mandatory = $true)][ValidateSet('start', 'stop')][string]$Action)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$data = if ($env:LUMEN_DATA_DIR) { $env:LUMEN_DATA_DIR } else { Join-Path $env:USERPROFILE '.lumen-birthday' }
$port = 4196
$url = "http://127.0.0.1:$port/login"
$recordFile = Join-Path $data 'local-4196.json'

function Get-LocalServer {
    if (-not (Test-Path -LiteralPath $recordFile -PathType Leaf)) { return }
    $record = Get-Content -LiteralPath $recordFile -Raw | ConvertFrom-Json
    if ($record.project -ne $project) { throw 'The local service record belongs to another project.' }
    $process = Get-Process -Id $record.id -ErrorAction SilentlyContinue
    # The start time protects other processes when Windows reuses a PID.
    if ($process -and $process.StartTime.ToUniversalTime().ToString('o') -eq $record.started -and $process.Path -eq $record.node) { return $process }
}

function Test-Ready {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2
        return ($response.StatusCode -eq 200 -and $response.Content.Contains('id="login-form"'))
    } catch { return $false }
}

$mutex = [Threading.Mutex]::new($false, 'Local\LumenBirthdayService4196')
$held = $false
try {
    try { $held = $mutex.WaitOne(15000) } catch [Threading.AbandonedMutexException] { $held = $true }
    if (-not $held) { throw 'Another start or stop command is still running.' }
    $existing = Get-LocalServer
    if ($Action -eq 'stop') {
        if ($existing) {
            Stop-Process -InputObject $existing
            if (-not $existing.WaitForExit(5000)) { throw 'The local server has not stopped yet.' }
        }
        if (Test-Path -LiteralPath $recordFile) { Remove-Item -LiteralPath $recordFile }
        Write-Output 'Lumen server is stopped.'
        return
    }

    if ($existing) {
        if (-not (Test-Ready)) { throw 'The recorded server process is running, but login is unavailable.' }
        Write-Output "Lumen server already running: $url"
        return
    }
    $node = (Get-Command node.exe -CommandType Application).Source
    $null = New-Item -ItemType Directory -Path $data -Force
    $env:LUMEN_DATA_DIR = (Resolve-Path -LiteralPath $data).ProviderPath
    $env:LUMEN_PORT = [string]$port
    $env:LUMEN_ORIGIN = "http://127.0.0.1:$port"
    $stdout = Join-Path $data 'local-4196.log'
    $stderr = Join-Path $data 'local-4196.error.log'
    $server = Start-Process -FilePath $node -ArgumentList 'server.mjs' -WorkingDirectory $project -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    try {
        $record = @{ id = $server.Id; project = $project; started = $server.StartTime.ToUniversalTime().ToString('o'); node = $node }
        $record | ConvertTo-Json -Compress | Set-Content -LiteralPath $recordFile -Encoding UTF8
        for ($attempt = 0; $attempt -lt 32; $attempt++) {
            if ($server.HasExited) { break }
            # Require this child to have listened successfully before probing the port.
            if ((Select-String -LiteralPath $stdout -SimpleMatch "Lumen listening on 127.0.0.1:$port" -Quiet) -and (Test-Ready)) {
                Write-Output "Lumen server running: $url"
                return
            }
            Start-Sleep -Milliseconds 200
        }
        throw "Lumen failed to start. See $stderr"
    } catch {
        if (-not $server.HasExited) { Stop-Process -InputObject $server }
        if (Test-Path -LiteralPath $recordFile) { Remove-Item -LiteralPath $recordFile }
        throw
    }
} catch {
    Write-Error $_.Exception.Message -ErrorAction Continue
    exit 1
} finally {
    if ($held) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
