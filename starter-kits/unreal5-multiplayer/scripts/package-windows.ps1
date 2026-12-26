param(
  [string]$EngineRoot = "C:\Program Files\Epic Games\UE_5.4",
  [string]$OutputDir = "$PSScriptRoot\..\Saved\FridayBuilds"
)

$RunUAT = Join-Path $EngineRoot "Engine\Build\BatchFiles\RunUAT.bat"
$Project = (Resolve-Path "$PSScriptRoot\..\FridayJamGame.uproject").Path

if (-not (Test-Path $RunUAT)) {
  throw "Could not find RunUAT.bat at $RunUAT. Pass -EngineRoot 'C:\Path\To\UE_5.x'."
}

& $RunUAT BuildCookRun `
  -project="$Project" `
  -noP4 -platform=Win64 -clientconfig=Shipping `
  -cook -allmaps -build -stage -pak -archive `
  -archivedirectory="$OutputDir"

if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host ""
Write-Host "Packaged build ready in: $OutputDir\Windows"
Write-Host "Open Friday Builds -> This Week -> Deploy Your Game -> Choose Game Folder -> select '$OutputDir\Windows'."
