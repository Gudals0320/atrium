# Atrium 실제 판 바로가기 만들기(P9, P18에 이름을 바꿈). 바로가기는 real.cmd를 최소화한 콘솔로 부르고, real.cmd가 창을 띄운 뒤 콘솔은 닫힌다.
# 쓰는 법: powershell -ExecutionPolicy Bypass -File app\scripts\make-shortcut.ps1 [-Dest <폴더>] [-Name Atrium] [-Icon <.ico 또는 exe,번호>]
# -Dest를 빼면 사용자 바탕화면에 만든다. 시험은 -Dest로 시험 폴더를 준다
# P404: -Arguments로 대상에 줄 인자를, -Style로 창 모양(1 보통, 7 최소화. 기본 7)을 준다. atrium install은 설치 폴더의 창 실행기(runtime\electron.exe "launcher")를 보통 창으로 준다
# P422: -Description으로 바로 가기 설명(속성 › 설명)을 준다. atrium install이 판 언어의 글을 넘긴다. 빼면 'Atrium'
# P69: -Target으로 설치 폴더의 실행기(Atrium.cmd)를 주면 바로가기가 설치 폴더의 지금 버전을 띄운다(atrium install이 준다). -WorkDir를 빼면 Target의 폴더
param(
  [string]$Dest = [Environment]::GetFolderPath('Desktop'),
  [string]$Name = 'Atrium',
  [string]$Icon = '',
  [string]$Target = '',
  [string]$WorkDir = '',
  [string]$Arguments = '',
  [int]$Style = 7,
  [string]$Description = 'Atrium'
)
$ErrorActionPreference = 'Stop'
$scripts = $PSScriptRoot
$appRoot = Split-Path -Parent $scripts
$target = if ($Target) { $Target } else { Join-Path $scripts 'real.cmd' }
if (-not (Test-Path $target)) { throw "Target file not found: $target" }
if (-not $WorkDir) { $WorkDir = if ($Target) { Split-Path -Parent $target } else { $appRoot } }
if (-not (Test-Path $Dest -PathType Container)) { throw "Folder not found: $Dest" }
# 아이콘: 준 것 → app\assets\icon.ico → Electron 실행 파일의 아이콘 → 없으면 기본
if (-not $Icon) {
  $ico = Join-Path $appRoot 'assets\icon.ico'
  $exe = Join-Path $appRoot 'node_modules\electron\dist\electron.exe'
  if (Test-Path $ico) { $Icon = $ico } elseif (Test-Path $exe) { $Icon = "$exe,0" }
}
$lnk = Join-Path $Dest "$Name.lnk"
$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = $target
$s.Arguments = $Arguments
$s.WorkingDirectory = $WorkDir
# 기본 최소화(콘솔 실행기). 창 실행기는 1
$s.WindowStyle = $Style
$s.Description = $Description
if ($Icon) { $s.IconLocation = $Icon }
$s.Save()
Write-Output $lnk
