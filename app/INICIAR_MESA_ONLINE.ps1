# gargoyleVTT - iniciador para desenvolvimento no Windows (sem o instalador).
# O proprio servidor liga o link publico quando o mestre cria a mesa online.
$ErrorActionPreference = 'Stop'
$folder = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $folder
$version = '2026.11.2'
$expected = '555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113'
try {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js nao encontrado. Instale a versao LTS em https://nodejs.org.' }
  $cloudflared = Join-Path $folder 'cloudflared.exe'
  $ok = (Test-Path $cloudflared) -and ((Get-FileHash $cloudflared -Algorithm SHA256).Hash.ToLower() -eq $expected)
  if (-not $ok) {
    Write-Host 'Baixando o Cloudflare Tunnel oficial...'
    $tmp = $cloudflared + '.download'
    Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/download/$version/cloudflared-windows-amd64.exe" -OutFile $tmp -UseBasicParsing
    if ((Get-FileHash $tmp -Algorithm SHA256).Hash.ToLower() -ne $expected) { Remove-Item $tmp -Force; throw 'O arquivo baixado nao confere. Download cancelado.' }
    Move-Item $tmp $cloudflared -Force
  }
  Start-Process 'http://127.0.0.1:3000/'
  Write-Host 'gargoyleVTT aberto. Feche esta janela para desligar.' -ForegroundColor Green
  & node servidor.js
} catch {
  Write-Host ('ERRO: ' + $_.Exception.Message) -ForegroundColor Red
  [void][Console]::ReadLine()
}
