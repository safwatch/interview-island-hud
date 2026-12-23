# Registers interview-island:// protocol (current user only, no admin) + Start Menu shortcut
$root = (Resolve-Path "$PSScriptRoot\..").Path
$electron = Join-Path $root "node_modules\electron\dist\electron.exe"
$main = Join-Path $root "desktop\main.cjs"

if (-not (Test-Path $electron)) { Write-Error "electron.exe not found. Run: pnpm install"; exit 1 }

$key = "HKCU:\Software\Classes\interview-island"
New-Item -Path $key -Force | Out-Null
Set-ItemProperty -Path $key -Name "(Default)" -Value "URL:Interview Island Protocol"
New-ItemProperty -Path $key -Name "URL Protocol" -Value "" -Force | Out-Null
New-Item -Path "$key\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "$key\shell\open\command" -Name "(Default)" -Value ('"{0}" "{1}" "%1"' -f $electron, $main)

$lnkDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
$lnk = Join-Path $lnkDir "Interview Island HUD.lnk"
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($lnk)
$sc.TargetPath = $electron
$sc.Arguments = "`"$main`""
$sc.WorkingDirectory = $root
$sc.Save()

Write-Output "Registered interview-island:// -> $electron"
Write-Output "Start Menu shortcut: $lnk"
