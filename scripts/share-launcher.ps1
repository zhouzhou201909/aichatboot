param(
  [switch]$Headless,
  [switch]$ForceRebuild,
  [switch]$StopOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$script:ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$script:LauncherDir = Join-Path $script:ProjectRoot "launcher"
$script:TempLauncherDir = Join-Path ([System.IO.Path]::GetTempPath()) "chatbot-app-share-launcher"
$script:StatePath = Join-Path $script:LauncherDir "launcher-state.json"
$script:BuildLogPath = Join-Path $script:LauncherDir "build.log"
$script:BuildErrPath = Join-Path $script:LauncherDir "build.err.log"
$script:ServerLogPath = Join-Path $script:LauncherDir "prod-start.log"
$script:ServerErrPath = Join-Path $script:LauncherDir "prod-start.err.log"
$script:TunnelLogPath = Join-Path $script:LauncherDir "localhost-run.log"
$script:ResultPath = Join-Path $script:LauncherDir "last-start-result.json"
$script:LocalUrl = "http://localhost:3000"
$script:LogWriter = $null
$script:LauncherBusy = $false
$script:RunDirectory = $null
$script:RunRootPath = $null

function Ensure-LauncherDirectory {
  if (-not (Test-Path $script:LauncherDir)) {
    New-Item -ItemType Directory -Path $script:LauncherDir | Out-Null
  }
}

function Ensure-DirectoryPath {
  param([string]$Path)

  if (-not (Test-Path $Path)) {
    New-Item -ItemType Directory -Path $Path -Force -ErrorAction Stop | Out-Null
  }
}

function Get-MetadataPathCandidates {
  param([string]$LeafName)

  $paths = @()

  foreach ($root in @($script:LauncherDir, $script:TempLauncherDir)) {
    $candidate = Join-Path $root $LeafName
    if (-not ($paths -contains $candidate)) {
      $paths += $candidate
    }
  }

  return $paths
}

function Write-MetadataFile {
  param(
    [string]$LeafName,
    [string]$Content
  )

  $firstError = $null

  foreach ($path in (Get-MetadataPathCandidates -LeafName $LeafName)) {
    try {
      Ensure-DirectoryPath -Path (Split-Path $path -Parent)
      Set-Content -Path $path -Value $Content -Encoding UTF8 -Force -ErrorAction Stop

      if ($LeafName -eq "launcher-state.json") {
        $script:StatePath = $path
      }

      if ($LeafName -eq "last-start-result.json") {
        $script:ResultPath = $path
      }

      if ((Split-Path $path -Parent) -ne $script:LauncherDir) {
        Emit-Status ("Project launcher metadata was not writable. Saved {0} in temporary folder: {1}" -f $LeafName, $path)
      }

      return $path
    } catch {
      if ($null -eq $firstError) {
        $firstError = $_
      }
    }
  }

  if ($null -ne $firstError) {
    throw $firstError
  }

  throw ("Unable to save metadata file {0}." -f $LeafName)
}

function Emit-Status {
  param([string]$Message)

  $timestamped = "[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $Message
  Write-Host $timestamped

  if ($null -ne $script:LogWriter) {
    & $script:LogWriter $timestamped
  }
}

function New-LauncherRunDirectory {
  $suffix = "{0}-{1}" -f (Get-Date -Format "yyyyMMdd-HHmmss-fff"), ([guid]::NewGuid().ToString("N").Substring(0, 6))
  $projectRunRoot = Join-Path $script:LauncherDir "runs"
  $tempRunRoot = Join-Path ([System.IO.Path]::GetTempPath()) "chatbot-app-share-launcher"

  foreach ($root in @($projectRunRoot, $tempRunRoot)) {
    try {
      Ensure-DirectoryPath -Path $root
      $path = Join-Path $root ("run-{0}" -f $suffix)
      New-Item -ItemType Directory -Path $path -Force -ErrorAction Stop | Out-Null

      $script:RunRootPath = $root
      return $path
    } catch {
    }
  }

  throw ("Unable to create a launcher run directory under either {0} or {1}." -f $projectRunRoot, $tempRunRoot)
}

function Initialize-RunArtifacts {
  $script:RunDirectory = New-LauncherRunDirectory
  $script:BuildLogPath = Join-Path $script:RunDirectory "build.log"
  $script:BuildErrPath = Join-Path $script:RunDirectory "build.err.log"
  $script:ServerLogPath = Join-Path $script:RunDirectory "prod-start.log"
  $script:ServerErrPath = Join-Path $script:RunDirectory "prod-start.err.log"
  $script:TunnelLogPath = Join-Path $script:RunDirectory "localhost-run.log"

  if ($script:RunRootPath -ne (Join-Path $script:LauncherDir "runs")) {
    Emit-Status ("Project launcher folder was not writable. Using temporary run folder: {0}" -f $script:RunDirectory)
  }
}

function Get-RunLogPath {
  param([string]$Name)

  if ([string]::IsNullOrWhiteSpace($script:RunDirectory)) {
    Initialize-RunArtifacts
  }

  return Join-Path $script:RunDirectory $Name
}

function Convert-ToFileToken {
  param([string]$Value)

  $token = $Value -replace "[^a-zA-Z0-9]+", "-"
  $token = $token.Trim("-")

  if ([string]::IsNullOrWhiteSpace($token)) {
    return "log"
  }

  return $token.ToLowerInvariant()
}

function Get-LogTail {
  param(
    [string]$Path,
    [int]$LineCount = 20
  )

  if (-not (Test-Path $Path)) {
    return ""
  }

  return ((Get-Content $Path -Tail $LineCount -ErrorAction SilentlyContinue) -join [Environment]::NewLine)
}

function Get-LauncherState {
  foreach ($path in (Get-MetadataPathCandidates -LeafName "launcher-state.json")) {
    if (-not (Test-Path $path)) {
      continue
    }

    try {
      $script:StatePath = $path
      return Get-Content $path -Raw | ConvertFrom-Json
    } catch {
    }
  }

  return $null
}

function Save-LauncherState {
  param([pscustomobject]$State)

  $json = $State | ConvertTo-Json -Depth 6
  Write-MetadataFile -LeafName "launcher-state.json" -Content $json | Out-Null
}

function Remove-LauncherState {
  foreach ($path in (Get-MetadataPathCandidates -LeafName "launcher-state.json")) {
    if (Test-Path $path) {
      try {
        Remove-Item $path -Force -ErrorAction Stop
      } catch {
      }
    }
  }
}

function Save-LauncherResult {
  param([pscustomobject]$State)

  $json = $State | ConvertTo-Json -Depth 6
  Write-MetadataFile -LeafName "last-start-result.json" -Content $json | Out-Null
}

function Test-ProcessAlive {
  param([Nullable[int]]$ProcessId)

  if ($null -eq $ProcessId) {
    return $false
  }

  try {
    Get-Process -Id $ProcessId -ErrorAction Stop | Out-Null
    return $true
  } catch {
    return $false
  }
}

function Stop-ManagedProcesses {
  $state = Get-LauncherState
  if ($null -eq $state) {
    Emit-Status "No managed processes were found in launcher state."
    return
  }

  $targets = @()

  if ($state.PSObject.Properties.Name -contains "TunnelPid" -and $state.TunnelPid) {
    $targets += [pscustomobject]@{ Pid = [int]$state.TunnelPid; Label = "Tunnel" }
  }

  if ($state.PSObject.Properties.Name -contains "TunnelWindowPid" -and $state.TunnelWindowPid) {
    $targets += [pscustomobject]@{ Pid = [int]$state.TunnelWindowPid; Label = "Tunnel window" }
  }

  if (
    $state.PSObject.Properties.Name -contains "ServerManaged" -and
    $state.ServerManaged -and
    $state.PSObject.Properties.Name -contains "ServerPid" -and
    $state.ServerPid
  ) {
    $targets += [pscustomobject]@{ Pid = [int]$state.ServerPid; Label = "Production server" }
  }

  foreach ($target in ($targets | Sort-Object Pid -Unique)) {
    try {
      $process = Get-Process -Id $target.Pid -ErrorAction Stop
      Stop-Process -Id $target.Pid -Force -ErrorAction Stop
      Emit-Status ("Stopped {0}, PID {1} ({2})." -f $target.Label, $target.Pid, $process.ProcessName)
    } catch {
      Emit-Status ("{0} PID {1} is not running anymore." -f $target.Label, $target.Pid)
    }
  }

  Remove-LauncherState
}

function Get-LatestSourceWriteTime {
  $watchList = @(
    "src",
    "public",
    "prisma",
    "package.json",
    "package-lock.json",
    "next.config.ts",
    "tailwind.config.ts",
    ".env",
    ".env.local"
  )

  $latest = [datetime]::MinValue

  foreach ($relativePath in $watchList) {
    $fullPath = Join-Path $script:ProjectRoot $relativePath
    if (-not (Test-Path $fullPath)) {
      continue
    }

    $item = Get-Item $fullPath
    if ($item.PSIsContainer) {
      $newestChild = Get-ChildItem -Path $fullPath -Recurse -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1

      if ($null -ne $newestChild -and $newestChild.LastWriteTimeUtc -gt $latest) {
        $latest = $newestChild.LastWriteTimeUtc
      }
    } elseif ($item.LastWriteTimeUtc -gt $latest) {
      $latest = $item.LastWriteTimeUtc
    }
  }

  return $latest
}

function Test-BuildRequired {
  if ($ForceRebuild) {
    return $true
  }

  $buildMarker = Join-Path $script:ProjectRoot ".next\BUILD_ID"
  if (-not (Test-Path $buildMarker)) {
    return $true
  }

  $lastSourceWrite = Get-LatestSourceWriteTime
  $lastBuildWrite = (Get-Item $buildMarker).LastWriteTimeUtc

  return $lastSourceWrite -gt $lastBuildWrite
}

function Test-LocalServerReady {
  try {
    $response = Invoke-WebRequest -Uri $script:LocalUrl -UseBasicParsing -TimeoutSec 3
    return $response.StatusCode -ge 200 -and $response.StatusCode -lt 500
  } catch {
    return $false
  }
}

function Wait-ForLocalServer {
  param(
    [int]$TimeoutSec = 90,
    [System.Diagnostics.Process]$Process = $null
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSec)

  while ((Get-Date) -lt $deadline) {
    if (Test-LocalServerReady) {
      return $true
    }

    if ($null -ne $Process) {
      $Process.Refresh()
      if ($Process.HasExited) {
        return $false
      }
    }

    Start-Sleep -Seconds 2
  }

  return Test-LocalServerReady
}

function Invoke-Build {
  $script:BuildLogPath = Get-RunLogPath -Name "build.log"
  $script:BuildErrPath = Get-RunLogPath -Name "build.err.log"
  Emit-Status "Changes detected. Running npm run build..."

  $process = Start-Process -FilePath "cmd.exe" `
    -ArgumentList @("/c", "npm run build") `
    -WorkingDirectory $script:ProjectRoot `
    -RedirectStandardOutput $script:BuildLogPath `
    -RedirectStandardError $script:BuildErrPath `
    -PassThru

  $process.WaitForExit()

  if ($process.ExitCode -ne 0) {
    $errorTail = Get-LogTail -Path $script:BuildErrPath -LineCount 30
    if ([string]::IsNullOrWhiteSpace($errorTail)) {
      $errorTail = Get-LogTail -Path $script:BuildLogPath -LineCount 30
    }

    throw "Build failed. Check:`n$script:BuildLogPath`n$script:BuildErrPath`n$errorTail"
  }

  Emit-Status "Build completed."
}

function Start-ProductionServer {
  if (Test-LocalServerReady) {
    Emit-Status "localhost:3000 is already available. Reusing the current server."
    return [pscustomobject]@{
      Managed = $false
      Pid = $null
      Reused = $true
    }
  }

  $previousState = Get-LauncherState
  if (
    $null -ne $previousState -and
    $previousState.PSObject.Properties.Name -contains "ServerManaged" -and
    $previousState.ServerManaged -and
    $previousState.PSObject.Properties.Name -contains "ServerPid" -and
    $previousState.ServerPid
  ) {
    try {
      Stop-Process -Id ([int]$previousState.ServerPid) -Force -ErrorAction Stop
      Emit-Status ("Stopped previous managed production server PID {0}." -f $previousState.ServerPid)
    } catch {
      Emit-Status "No previous managed production server process was left behind."
    }
  }

  if (Test-BuildRequired) {
    Invoke-Build
  } else {
    Emit-Status "Existing build is fresh enough. Skipping npm run build."
  }

  $script:ServerLogPath = Get-RunLogPath -Name "prod-start.log"
  $script:ServerErrPath = Get-RunLogPath -Name "prod-start.err.log"
  Emit-Status "Starting production server..."

  $process = Start-Process -FilePath "cmd.exe" `
    -ArgumentList @("/c", "npm start") `
    -WorkingDirectory $script:ProjectRoot `
    -RedirectStandardOutput $script:ServerLogPath `
    -RedirectStandardError $script:ServerErrPath `
    -PassThru

  if (-not (Wait-ForLocalServer -TimeoutSec 90 -Process $process)) {
    $errorTail = Get-LogTail -Path $script:ServerErrPath -LineCount 30
    if ([string]::IsNullOrWhiteSpace($errorTail)) {
      $errorTail = Get-LogTail -Path $script:ServerLogPath -LineCount 30
    }

    throw "Production server failed to start. Check:`n$script:ServerLogPath`n$script:ServerErrPath`n$errorTail"
  }

  Emit-Status ("Production server is ready at {0}." -f $script:LocalUrl)

  return [pscustomobject]@{
    Managed = $true
    Pid = $process.Id
    Reused = $false
  }
}

function Get-FirstChildProcessId {
  param([int]$ParentId)

  try {
    $child = Get-CimInstance Win32_Process -Filter "ParentProcessId = $ParentId" |
      Sort-Object ProcessId |
      Select-Object -First 1

    if ($null -ne $child) {
      return [int]$child.ProcessId
    }
  } catch {
  }

  try {
    $sshProcess = Get-Process ssh -ErrorAction Stop |
      Sort-Object StartTime -Descending |
      Select-Object -First 1

    if ($null -ne $sshProcess) {
      return [int]$sshProcess.Id
    }
  } catch {
  }

  return $null
}

function Get-LatestSshProcessId {
  try {
    $sshProcess = Get-Process ssh -ErrorAction Stop |
      Sort-Object StartTime -Descending |
      Select-Object -First 1

    if ($null -ne $sshProcess) {
      return [int]$sshProcess.Id
    }
  } catch {
  }

  return $null
}

function Wait-ForTunnelUrl {
  param([int]$TimeoutSec = 45)

  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  $pattern = "https://[a-zA-Z0-9.-]+"

  while ((Get-Date) -lt $deadline) {
    if (Test-Path $script:TunnelLogPath) {
      $content = Get-Content $script:TunnelLogPath -Raw -ErrorAction SilentlyContinue
      if (-not [string]::IsNullOrWhiteSpace($content)) {
        $matches = [regex]::Matches($content, $pattern)
        if ($matches.Count -gt 0) {
          foreach ($match in $matches) {
            try {
              $uri = [uri]$match.Value
              if ($uri.Host -match "\.lhr\.life$") {
                return $uri.AbsoluteUri
              }
            } catch {
            }
          }
        }
      }
    }

    Start-Sleep -Seconds 1
  }

  return $null
}

function Test-PublicUrlReady {
  param([string]$Url)

  try {
    $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 10
    if ($response.StatusCode -lt 200 -or $response.StatusCode -ge 500) {
      return $false
    }

    if ($response.Content -match "no tunnel here") {
      return $false
    }

    return $response.Content -match "<html" -or $response.Content -match "<!DOCTYPE html"
  } catch {
    return $false
  }
}

function Wait-ForPublicUrlReady {
  param(
    [string]$Url,
    [int]$TimeoutSec = 40
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSec)

  while ((Get-Date) -lt $deadline) {
    if (Test-PublicUrlReady -Url $Url) {
      return $true
    }

    Start-Sleep -Seconds 2
  }

  return (Test-PublicUrlReady -Url $Url)
}

function Find-LiveExistingPublicUrl {
  $candidatePaths = @(
    $script:StatePath,
    $script:ResultPath,
    $script:TunnelLogPath,
    (Join-Path $script:ProjectRoot "localhost-run-prod.log"),
    (Join-Path $script:ProjectRoot "localhost-run-live.log"),
    (Join-Path $script:ProjectRoot "localhost-run.log")
  )

  $pattern = "https://[a-zA-Z0-9.-]+"
  $candidates = @()

  foreach ($path in $candidatePaths) {
    if (-not (Test-Path $path)) {
      continue
    }

    $content = Get-Content $path -Raw -ErrorAction SilentlyContinue
    if ([string]::IsNullOrWhiteSpace($content)) {
      continue
    }

    $matches = [regex]::Matches($content, $pattern)
    foreach ($match in $matches) {
      try {
        $uri = [uri]$match.Value
        if ($uri.Host -match "\.lhr\.life$") {
          $candidates += $uri.AbsoluteUri
        }
      } catch {
      }
    }
  }

  foreach ($url in ($candidates | Select-Object -Unique)) {
    if (Test-PublicUrlReady -Url $url) {
      return $url
    }
  }

  return $null
}

function Get-TunnelFailureSummary {
  if (-not (Test-Path $script:TunnelLogPath)) {
    return "No tunnel log was created."
  }

  $content = Get-Content $script:TunnelLogPath -Raw -ErrorAction SilentlyContinue
  if ([string]::IsNullOrWhiteSpace($content)) {
    return "Tunnel log stayed empty."
  }

  foreach ($pattern in @("Connection timed out", "Permission denied", "Connection reset", "Could not resolve hostname")) {
    if ($content -match [regex]::Escape($pattern)) {
      return $pattern
    }
  }

  $tail = Get-LogTail -Path $script:TunnelLogPath -LineCount 12
  if ([string]::IsNullOrWhiteSpace($tail)) {
    return "Tunnel attempt ended without a readable URL."
  }

  return $tail
}

function Stop-TunnelAttempt {
  param([int[]]$Pids)

  foreach ($processId in ($Pids | Where-Object { $_ } | Sort-Object -Unique)) {
    try {
      Stop-Process -Id $processId -Force -ErrorAction Stop
    } catch {
    }
  }
}

function Start-Tunnel {
  $existingPublicUrl = Find-LiveExistingPublicUrl
  if (-not [string]::IsNullOrWhiteSpace($existingPublicUrl)) {
    $existingTunnelPid = Get-LatestSshProcessId
    Emit-Status ("Reusing an already live public URL: {0}" -f $existingPublicUrl)
    return [pscustomobject]@{
      WindowPid = $null
      Pid = $existingTunnelPid
      PublicUrl = $existingPublicUrl
    }
  }

  $previousState = Get-LauncherState

  foreach ($property in @("TunnelPid", "TunnelWindowPid")) {
    if ($null -eq $previousState) {
      continue
    }

    if ($previousState.PSObject.Properties.Name -contains $property -and $previousState.$property) {
      try {
        Stop-Process -Id ([int]$previousState.$property) -Force -ErrorAction Stop
        Emit-Status ("Stopped previous managed {0} PID {1}." -f $property, $previousState.$property)
      } catch {
        Emit-Status ("Previous managed {0} PID {1} was already gone." -f $property, $previousState.$property)
      }
    }
  }

  $attempts = @(
    [pscustomobject]@{
      Name = "account tunnel"
      Host = "localhost.run"
      ExtraArgs = "-- --output json"
    },
    [pscustomobject]@{
      Name = "anonymous tunnel"
      Host = "nokey@localhost.run"
      ExtraArgs = ""
    }
  )

  foreach ($attempt in $attempts) {
    $attemptToken = Convert-ToFileToken -Value $attempt.Name
    $script:TunnelLogPath = Get-RunLogPath -Name ("localhost-run-{0}.log" -f $attemptToken)
    Emit-Status ("Creating public tunnel via {0}..." -f $attempt.Name)

    $cmdLine = "title Chatbot Public Tunnel && ssh.exe -o StrictHostKeyChecking=no -o ServerAliveInterval=60 -o ConnectTimeout=15 -R 80:localhost:3000 {0} {1} > ""{2}"" 2>&1" -f $attempt.Host, $attempt.ExtraArgs, $script:TunnelLogPath
    $windowProcess = Start-Process -FilePath "cmd.exe" `
      -ArgumentList @("/k", $cmdLine) `
      -WorkingDirectory $script:ProjectRoot `
      -WindowStyle Minimized `
      -PassThru

    $publicUrl = Wait-ForTunnelUrl -TimeoutSec 30
    $tunnelPid = Get-FirstChildProcessId -ParentId $windowProcess.Id

    if (-not [string]::IsNullOrWhiteSpace($publicUrl)) {
      Emit-Status ("Public URL received. Checking availability: {0}" -f $publicUrl)

      if (Wait-ForPublicUrlReady -Url $publicUrl -TimeoutSec 45) {
        Emit-Status ("Public URL is ready: {0}" -f $publicUrl)

        return [pscustomobject]@{
          WindowPid = $windowProcess.Id
          Pid = $tunnelPid
          PublicUrl = $publicUrl
        }
      }

      Emit-Status ("URL {0} was created but did not become ready in time. Trying the next tunnel option." -f $publicUrl)
    } else {
      $failureSummary = Get-TunnelFailureSummary
      Emit-Status ("Tunnel attempt {0} did not produce a URL: {1}" -f $attempt.Name, $failureSummary)
    }

    Stop-TunnelAttempt -Pids @($tunnelPid, $windowProcess.Id)
  }

  throw "All tunnel attempts failed. Check:`n$script:TunnelLogPath"
}

function Start-ShareStack {
  Ensure-LauncherDirectory
  Initialize-RunArtifacts
  Emit-Status "Launcher is ready. Preparing the shareable environment."

  $previousState = Get-LauncherState
  $server = Start-ProductionServer
  $tunnel = Start-Tunnel

  $serverPid = $server.Pid
  $serverManaged = $server.Managed
  if (
    -not $serverManaged -and
    $null -ne $previousState -and
    $previousState.PSObject.Properties.Name -contains "ServerManaged" -and
    $previousState.ServerManaged -and
    $previousState.PSObject.Properties.Name -contains "ServerPid" -and
    (Test-ProcessAlive -ProcessId ([Nullable[int]]$previousState.ServerPid))
  ) {
    $serverPid = [int]$previousState.ServerPid
    $serverManaged = $true
  }

  $tunnelWindowPid = $tunnel.WindowPid
  $tunnelPid = $tunnel.Pid
  if ($null -eq $tunnelPid -and $null -eq $tunnelWindowPid -and $null -ne $previousState) {
    if (
      $previousState.PSObject.Properties.Name -contains "TunnelWindowPid" -and
      (Test-ProcessAlive -ProcessId ([Nullable[int]]$previousState.TunnelWindowPid))
    ) {
      $tunnelWindowPid = [int]$previousState.TunnelWindowPid
    }

    if (
      $previousState.PSObject.Properties.Name -contains "TunnelPid" -and
      (Test-ProcessAlive -ProcessId ([Nullable[int]]$previousState.TunnelPid))
    ) {
      $tunnelPid = [int]$previousState.TunnelPid
    }
  }

  $state = [pscustomobject]@{
    StartedAt = (Get-Date).ToString("o")
    LocalUrl = $script:LocalUrl
    PublicUrl = $tunnel.PublicUrl
    ServerPid = $serverPid
    ServerManaged = $serverManaged
    TunnelWindowPid = $tunnelWindowPid
    TunnelPid = $tunnelPid
    BuildLog = $script:BuildLogPath
    BuildErrLog = $script:BuildErrPath
    ServerLog = $script:ServerLogPath
    ServerErrLog = $script:ServerErrPath
    TunnelLog = $script:TunnelLogPath
  }

  try {
    Save-LauncherState -State $state
    Save-LauncherResult -State $state
  } catch {
    Emit-Status ("Launcher metadata could not be written, but the share link is ready: {0}" -f $_.Exception.Message)
  }

  try {
    Set-Clipboard -Value $tunnel.PublicUrl
    Emit-Status "Public URL copied to clipboard."
  } catch {
    Emit-Status "Public URL is ready, but clipboard copy failed."
  }

  return $state
}

function Show-LauncherUi {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing

  $form = New-Object System.Windows.Forms.Form
  $form.Text = "Chatbot Share Launcher"
  $form.StartPosition = "CenterScreen"
  $form.Size = New-Object System.Drawing.Size(760, 620)
  $form.MinimumSize = New-Object System.Drawing.Size(760, 620)
  $form.BackColor = [System.Drawing.ColorTranslator]::FromHtml("#eef4ff")

  $titleLabel = New-Object System.Windows.Forms.Label
  $titleLabel.Text = "One-click share startup"
  $titleLabel.Location = New-Object System.Drawing.Point(24, 20)
  $titleLabel.Size = New-Object System.Drawing.Size(380, 32)
  $titleLabel.Font = New-Object System.Drawing.Font("Segoe UI", 16, [System.Drawing.FontStyle]::Bold)

  $hintLabel = New-Object System.Windows.Forms.Label
  $hintLabel.Text = "This launcher checks the build, starts npm start, and creates a public tunnel."
  $hintLabel.Location = New-Object System.Drawing.Point(24, 54)
  $hintLabel.Size = New-Object System.Drawing.Size(690, 24)
  $hintLabel.Font = New-Object System.Drawing.Font("Segoe UI", 10)
  $hintLabel.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#5f6b85")

  $statusLabel = New-Object System.Windows.Forms.Label
  $statusLabel.Text = "Status: waiting to start"
  $statusLabel.Location = New-Object System.Drawing.Point(24, 92)
  $statusLabel.Size = New-Object System.Drawing.Size(690, 24)
  $statusLabel.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)

  $urlLabel = New-Object System.Windows.Forms.Label
  $urlLabel.Text = "Public URL"
  $urlLabel.Location = New-Object System.Drawing.Point(24, 128)
  $urlLabel.Size = New-Object System.Drawing.Size(100, 22)
  $urlLabel.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)

  $urlBox = New-Object System.Windows.Forms.TextBox
  $urlBox.Location = New-Object System.Drawing.Point(24, 154)
  $urlBox.Size = New-Object System.Drawing.Size(690, 34)
  $urlBox.ReadOnly = $true
  $urlBox.Font = New-Object System.Drawing.Font("Consolas", 11)

  $startButton = New-Object System.Windows.Forms.Button
  $startButton.Text = "Start share"
  $startButton.Location = New-Object System.Drawing.Point(24, 206)
  $startButton.Size = New-Object System.Drawing.Size(140, 40)
  $startButton.BackColor = [System.Drawing.ColorTranslator]::FromHtml("#2f6bff")
  $startButton.ForeColor = [System.Drawing.Color]::White
  $startButton.FlatStyle = "Flat"

  $openButton = New-Object System.Windows.Forms.Button
  $openButton.Text = "Open link"
  $openButton.Location = New-Object System.Drawing.Point(180, 206)
  $openButton.Size = New-Object System.Drawing.Size(140, 40)
  $openButton.FlatStyle = "Flat"

  $copyButton = New-Object System.Windows.Forms.Button
  $copyButton.Text = "Copy link"
  $copyButton.Location = New-Object System.Drawing.Point(336, 206)
  $copyButton.Size = New-Object System.Drawing.Size(140, 40)
  $copyButton.FlatStyle = "Flat"

  $stopButton = New-Object System.Windows.Forms.Button
  $stopButton.Text = "Stop launcher processes"
  $stopButton.Location = New-Object System.Drawing.Point(492, 206)
  $stopButton.Size = New-Object System.Drawing.Size(222, 40)
  $stopButton.FlatStyle = "Flat"

  $logLabel = New-Object System.Windows.Forms.Label
  $logLabel.Text = "Launcher log"
  $logLabel.Location = New-Object System.Drawing.Point(24, 270)
  $logLabel.Size = New-Object System.Drawing.Size(100, 22)
  $logLabel.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)

  $logBox = New-Object System.Windows.Forms.TextBox
  $logBox.Location = New-Object System.Drawing.Point(24, 298)
  $logBox.Size = New-Object System.Drawing.Size(690, 232)
  $logBox.Multiline = $true
  $logBox.ScrollBars = "Vertical"
  $logBox.ReadOnly = $true
  $logBox.BackColor = [System.Drawing.ColorTranslator]::FromHtml("#f7faff")
  $logBox.Font = New-Object System.Drawing.Font("Consolas", 10)

  $noteLabel = New-Object System.Windows.Forms.Label
  $noteLabel.Text = "Closing this window does not stop the share link. The server and tunnel keep running in the background."
  $noteLabel.Location = New-Object System.Drawing.Point(24, 542)
  $noteLabel.Size = New-Object System.Drawing.Size(690, 24)
  $noteLabel.Font = New-Object System.Drawing.Font("Segoe UI", 9)
  $noteLabel.ForeColor = [System.Drawing.ColorTranslator]::FromHtml("#5f6b85")

  $form.Controls.AddRange(@(
      $titleLabel,
      $hintLabel,
      $statusLabel,
      $urlLabel,
      $urlBox,
      $startButton,
      $openButton,
      $copyButton,
      $stopButton,
      $logLabel,
      $logBox,
      $noteLabel
    ))

  $script:LogWriter = {
    param([string]$Line)

    $logBox.AppendText($Line + [Environment]::NewLine)
    $logBox.SelectionStart = $logBox.TextLength
    $logBox.ScrollToCaret()
    [System.Windows.Forms.Application]::DoEvents()
  }

  $startAction = {
    if ($script:LauncherBusy) {
      return
    }

    $script:LauncherBusy = $true
    $startButton.Enabled = $false
    $statusLabel.Text = "Status: starting..."

    try {
      $result = Start-ShareStack
      $urlBox.Text = $result.PublicUrl
      $statusLabel.Text = "Status: ready to share"
    } catch {
      $statusLabel.Text = "Status: failed"
      Emit-Status ("Launcher failed: {0}" -f $_.Exception.Message)
      [System.Windows.Forms.MessageBox]::Show(
        "Startup failed. Check the log area and the launcher folder for details.",
        "Launcher failed",
        [System.Windows.Forms.MessageBoxButtons]::OK,
        [System.Windows.Forms.MessageBoxIcon]::Error
      ) | Out-Null
    } finally {
      $startButton.Enabled = $true
      $script:LauncherBusy = $false
    }
  }

  $startButton.Add_Click($startAction)

  $openButton.Add_Click({
      if ([string]::IsNullOrWhiteSpace($urlBox.Text)) {
        [System.Windows.Forms.MessageBox]::Show("No public URL is available yet.", "Info") | Out-Null
        return
      }

      Start-Process $urlBox.Text
    })

  $copyButton.Add_Click({
      if ([string]::IsNullOrWhiteSpace($urlBox.Text)) {
        [System.Windows.Forms.MessageBox]::Show("There is no link to copy yet.", "Info") | Out-Null
        return
      }

      try {
        Set-Clipboard -Value $urlBox.Text
        Emit-Status "Link copied to clipboard again."
      } catch {
        Emit-Status "Copy to clipboard failed."
      }
    })

  $stopButton.Add_Click({
      Stop-ManagedProcesses
      $urlBox.Text = ""
      $statusLabel.Text = "Status: launcher processes stopped"
    })

  $existingState = Get-LauncherState
  if ($null -ne $existingState -and $existingState.PSObject.Properties.Name -contains "PublicUrl" -and $existingState.PublicUrl) {
    $urlBox.Text = $existingState.PublicUrl
    $statusLabel.Text = "Status: previous launcher state found"
  }

  $form.Add_Shown({
      & $startAction
    })

  [void]$form.ShowDialog()
}

Ensure-LauncherDirectory

if ($StopOnly) {
  Stop-ManagedProcesses
  exit 0
}

try {
  if ($Headless) {
    $result = Start-ShareStack
    $result | ConvertTo-Json -Depth 6
    exit 0
  }

  Show-LauncherUi
  exit 0
} catch {
  Emit-Status ("Launcher execution failed: {0}" -f $_.Exception.Message)
  exit 1
}
