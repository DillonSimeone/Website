param(
    [string]$GameDir = ""
)

$ErrorActionPreference = "Stop"

if (-not $GameDir) {
    foreach ($drv in (Get-PSDrive -PSProvider FileSystem)) {
        foreach ($sub in @("SteamLibrary\steamapps\common\MonsterHunterWilds", "Program Files (x86)\Steam\steamapps\common\MonsterHunterWilds")) {
            $cand = Join-Path $drv.Root $sub
            if (Test-Path $cand) { $GameDir = $cand; break }
        }
        if ($GameDir) { break }
    }
}

if (-not $GameDir -or -not (Test-Path $GameDir)) {
    Write-Error "MonsterHunterWilds directory not found on any drive. Pass -GameDir explicitly."
}

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$AutorunDst = Join-Path $GameDir "reframework\autorun"
$DataDst = Join-Path $GameDir "reframework\data\rpg_mod"

New-Item -ItemType Directory -Force -Path $AutorunDst | Out-Null
New-Item -ItemType Directory -Force -Path $DataDst | Out-Null

# Copy entry script and module folder
Copy-Item -Path (Join-Path $RepoRoot "lua\autorun\mhw_rpg_mod.lua") -Destination $AutorunDst -Force
Copy-Item -Path (Join-Path $RepoRoot "lua\autorun\mhw_rpg") -Destination $AutorunDst -Recurse -Force

Write-Host "Synced Lua scripts to: $AutorunDst" -ForegroundColor Green
Write-Host "IPC data directory:    $DataDst" -ForegroundColor Cyan

# Queue automatic hot-reload command (UTF-8 without BOM so REFramework JSON parser succeeds)
$CmdFile = Join-Path $DataDst "commands.json"
$Utf8NoBom = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText($CmdFile, '[{"id": 1, "type": "reload_scripts", "payload": {}}]', $Utf8NoBom)
Write-Host "Queued auto-reload command in $CmdFile" -ForegroundColor Yellow
