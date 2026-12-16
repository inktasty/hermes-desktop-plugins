# Deploy the desktop plugins into the app's plugin folder on THIS machine.
#
#   ...\deploy-windows.ps1 -ScriptsDir /opt/hermes/scripts   # the GATEWAY's folder
#   (or set HERMES_HOME in this shell and omit -ScriptsDir; it cannot be guessed,
#    because it belongs to the gateway, not to this machine)
#   ...\deploy-windows.ps1 -AppDir C:\tmp\plugins -Only session-usage
#
# Use this when the gateway is REMOTE from the app (e.g. the app on Windows, the
# gateway on Linux): __HERMES_SCRIPTS__ is replaced with the GATEWAY's scripts
# path, so install.sh's Windows default (%LOCALAPPDATA%\hermes\scripts) is the
# wrong path for that setup. install.sh stays the right tool for a local gateway.
[CmdletBinding()]
param(
    [string]$ScriptsDir,
    [string]$AppDir,
    [string]$Only
)

$ErrorActionPreference = 'Stop'

# The app's plugin folder. Match the Windows app's own ordinary-home resolution:
# LOCALAPPDATA missing or whitespace falls back to <home>\AppData\Local, and an
# upgraded install whose legacy <home>\.hermes exists keeps using it while the
# new default home does not. Creating the new default here would itself flip the
# app away from that legacy home. A custom HERMES_HOME is deliberately not used
# here: in this script it names the gateway home, so a custom app home needs an
# explicit -AppDir.
if (-not $AppDir) {
    $userHome = $env:USERPROFILE
    if (-not $userHome) { $userHome = $HOME }
    if ($userHome) { $userHome = $userHome.Trim() }

    $localAppData = $env:LOCALAPPDATA
    if ($localAppData) { $localAppData = $localAppData.Trim() }
    if (-not $localAppData) {
        if (-not $userHome) {
            Write-Host 'error: no -AppDir given, and neither LOCALAPPDATA nor a user home is available in this shell.'
            Write-Host '       pass the app plugin folder, e.g. -AppDir C:\Users\you\AppData\Local\hermes\desktop-plugins'
            exit 1
        }
        $localAppData = Join-Path (Join-Path $userHome 'AppData') 'Local'
    }

    $defaultHome = Join-Path $localAppData 'hermes'
    $legacyHome = if ($userHome) { Join-Path $userHome '.hermes' } else { $null }
    $appHome = $defaultHome
    if ($legacyHome -and
        -not [System.IO.Directory]::Exists($defaultHome) -and
        [System.IO.Directory]::Exists($legacyHome)) {
        $appHome = $legacyHome
    }
    $AppDir = Join-Path $appHome 'desktop-plugins'
}

# -ScriptsDir is the GATEWAY's scripts folder, so it cannot be guessed from here: a
# wrong value bakes into every plugin and only shows up much later, as a confusing
# "no working python on the gateway shell" error in a chip. Derive it from
# HERMES_HOME when that happens to be set in this shell, otherwise refuse.
if (-not $ScriptsDir) {
    if ($env:HERMES_HOME) {
        $ScriptsDir = $env:HERMES_HOME.Replace('\', '/').TrimEnd('/') + '/scripts'
        Write-Host "no -ScriptsDir given; using HERMES_HOME: $ScriptsDir"
    } else {
        Write-Host 'error: no -ScriptsDir given, and HERMES_HOME is not set in this shell.'
        Write-Host '       pass the GATEWAY scripts dir, e.g. -ScriptsDir /opt/hermes/scripts'
        exit 1
    }
}

# The gateway executes the baked-in path from each session's frozen working
# directory, not from the scripts folder. A relative value therefore means a
# different file (or no file) depending on the session, so accept only path
# forms that are absolute on the gateway: POSIX-rooted, drive-rooted, or UNC.
$scriptsIsAbsolute = $ScriptsDir.StartsWith('/') -or
    $ScriptsDir.StartsWith('\') -or
    ($ScriptsDir -match '^[A-Za-z]:[\\/]')
if (-not $scriptsIsAbsolute) {
    Write-Host "error: -ScriptsDir must be absolute on the gateway; got '$ScriptsDir'."
    Write-Host '       use a POSIX path (/...), a drive path (C:\... or C:/...), or a UNC path (\\server\share\...)'
    exit 1
}

# Plugin sources are read from this script's own repo clone, never from AppDir.
$repoRoot = $PSScriptRoot

# $PSScriptRoot is populated only when the script runs from a file. Invoking it from a
# string (iex) leaves it empty, and every source path below would then resolve against
# nothing.
if (-not $repoRoot) {
    Write-Host 'error: $PSScriptRoot is empty; run this with -File, not dot-sourced or via iex.'
    exit 1
}
$pluginIds = @('deepseek-rate', 'opencode-usage', 'session-usage', 'context-runway')

# The shipped placeholder; every occurrence is replaced with the scripts path.
$scriptsToken = '__HERMES_SCRIPTS__'

if ($Only) {
    if ($pluginIds -notcontains $Only) {
        Write-Host "unknown plugin id '$Only'; expected one of: $($pluginIds -join ', ')"
        exit 1
    }
    $pluginIds = @($Only)
}

# The destination belongs to the app, never to this checkout. If they are the
# same directory, token substitution would rewrite the source plugin itself and
# destroy the placeholder every later deploy depends on. Compare full file
# paths case-insensitively because this script targets Windows.
foreach ($id in $pluginIds) {
    $src = Join-Path $repoRoot "desktop-plugins\$id\plugin.js"
    $dest = Join-Path (Join-Path $AppDir $id) 'plugin.js'
    if ([System.IO.File]::Exists($src) -and
        [System.IO.Path]::GetFullPath($src).Equals([System.IO.Path]::GetFullPath($dest), [System.StringComparison]::OrdinalIgnoreCase)) {
        Write-Host "error: -AppDir resolves to this clone's desktop-plugins folder; deploying would rewrite the plugin source $src"
        Write-Host '       pass the app plugin folder, e.g. -AppDir C:\Users\you\AppData\Local\hermes\desktop-plugins'
        exit 1
    }
}

# UTF-8 without a BOM: the app reads the file as plain JS.
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$failed = $false

foreach ($id in $pluginIds) {
    $src = Join-Path $repoRoot "desktop-plugins\$id\plugin.js"
    $dest = Join-Path (Join-Path $AppDir $id) 'plugin.js'

    if (-not [System.IO.File]::Exists($src)) {
        Write-Host "missing source $src"
        $failed = $true
        continue
    }

    # Point the plugin at the gateway's scripts. Nothing else in the file changes.
    # The path is spliced into a SINGLE-QUOTED JS string literal, so a backslash or a
    # quote in it has to be escaped for the literal first, exactly as install.sh does:
    # an unescaped quote makes the whole plugin a syntax error, and JS would eat the
    # backslashes and deploy a mangled path. Backslashes first, then quotes.
    $scriptsLit = $ScriptsDir.Replace('\', '\\').Replace("'", "\'")
    $content = ([System.IO.File]::ReadAllText($src)).Replace($scriptsToken, $scriptsLit)

    # A clone on Windows may check files out as CRLF (core.autocrlf=true) while the
    # committed blob is LF. The deployed file must stay byte-identical to the
    # canonical LF file, or a deployment can no longer be proved by comparing hashes
    # across machines, so normalize before comparing or writing.
    $content = $content.Replace("`r`n", "`n")

    $destDir = Split-Path -Parent $dest
    if (-not [System.IO.Directory]::Exists($destDir)) {
        [System.IO.Directory]::CreateDirectory($destDir) | Out-Null
    }

    # Skip the write when the app copy already holds this exact content.
    $existing = $null
    if ([System.IO.File]::Exists($dest)) { $existing = [System.IO.File]::ReadAllText($dest) }

    if ($existing -ceq $content) {
        Write-Host "unchanged $dest"
    } else {
        [System.IO.File]::WriteAllText($dest, $content, $utf8NoBom)
        $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $dest).Hash
        Write-Host "wrote $dest"
        Write-Host "  sha256 $hash"
    }

    # The one bug this must never have: the placeholder surviving from repo to app.
    if ([System.IO.File]::ReadAllText($dest).Contains($scriptsToken)) {
        Write-Host "FAIL: $dest still contains $scriptsToken"
        $failed = $true
    }
}

Write-Host ''
Write-Host "plugins deployed to $AppDir"
Write-Host "scripts path baked into the plugins: $ScriptsDir"
Write-Host "confirm <that path>/opencode_go_usage.py exists ON THE GATEWAY -- it cannot be checked from here."
Write-Host 'The app hot-reloads an edited plugin within seconds; a NEW plugin folder needs "Reload desktop plugins" from the command palette (Ctrl+K / Cmd+K).'

if ($failed) { exit 1 }
exit 0
