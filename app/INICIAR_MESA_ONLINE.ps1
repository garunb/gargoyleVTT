# gargoyleVTT alpha 0.1.2 - iniciador temporario para Windows.
$ErrorActionPreference = 'Stop'
$folder = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $folder
$serverProcess = $null
$tunnelProcess = $null
$publicFile = Join-Path $folder '.garu-public-url'
$logDir = Join-Path $env:TEMP ('garu-vtt-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
try {
  Write-Host '=== gargoyleVTT alpha 0.1.2 - MESA ONLINE TEMPORARIA ===' -ForegroundColor Magenta
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCmd) { throw 'Node.js nao encontrado. Instale a versao LTS em https://nodejs.org e execute novamente.' }
  $nodeVersion = & node -p "process.versions.node.split('.')[0]"
  if ([int]$nodeVersion -lt 18) { throw 'Atualize o Node.js para a versao 18 ou superior.' }
  # Usa cloudflared instalado ou baixa uma copia portatil oficial na primeira vez.
  $cloudCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
  if ($cloudCmd) { $cloudflared = $cloudCmd.Source }
  else {
    $cloudflared = Join-Path $folder 'cloudflared.exe'
    if (-not (Test-Path $cloudflared)) {
      Write-Host 'Baixando Cloudflare Tunnel oficial (somente na primeira execucao)...'
      $arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
      $asset = if ($arch -eq 'Arm64') { 'cloudflared-windows-arm64.exe' } else { 'cloudflared-windows-amd64.exe' }
      $url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/' + $asset
      $tmp = $cloudflared + '.download'
      Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing
      if ((Get-Item $tmp).Length -lt 1000000) { Remove-Item $tmp -Force; throw 'Download do Cloudflared incompleto.' }
      Move-Item $tmp $cloudflared -Force
    }
  }
  if (Test-Path $publicFile) { Remove-Item $publicFile -Force }
  # Impede utilizar por engano uma instancia antiga na mesma porta.
  try {
    $probe = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/api/network' -TimeoutSec 2 -UseBasicParsing
    throw 'A porta 3000 ja esta ocupada. Feche o outro servidor antes de abrir esta mesa.'
  } catch {
    if ($_.Exception.Message -like '*porta 3000*') { throw }
  }
  $nodeOut = Join-Path $logDir 'servidor.out.log'
  $nodeErr = Join-Path $logDir 'servidor.err.log'
  $serverProcess = Start-Process -FilePath $nodeCmd.Source -ArgumentList 'servidor.js' -WorkingDirectory $folder -RedirectStandardOutput $nodeOut -RedirectStandardError $nodeErr -PassThru -WindowStyle Hidden
  $ok=$false
  for ($i=0;$i -lt 40;$i++) {
    if ($serverProcess.HasExited) { throw ('Servidor encerrou: ' + (Get-Content $nodeErr -Raw -ErrorAction SilentlyContinue)) }
    try { $r=Invoke-WebRequest -Uri 'http://127.0.0.1:3000/api/network' -TimeoutSec 2 -UseBasicParsing; if ($r.StatusCode -eq 200) {$ok=$true;break} } catch {}
    Start-Sleep -Milliseconds 300
  }
  if (-not $ok) { throw 'O servidor local nao respondeu.' }
  Write-Host 'Servidor iniciado no seu PC.' -ForegroundColor Green
  $tunOut = Join-Path $logDir 'tunnel.out.log'
  $tunErr = Join-Path $logDir 'tunnel.err.log'
  $tunnelProcess = Start-Process -FilePath $cloudflared -ArgumentList @('tunnel','--url','http://127.0.0.1:3000','--no-autoupdate') -WorkingDirectory $folder -RedirectStandardOutput $tunOut -RedirectStandardError $tunErr -PassThru -WindowStyle Hidden
  Write-Host 'Solicitando link temporario HTTPS...'
  $publicUrl=$null
  for ($i=0;$i -lt 120;$i++) {
    if ($tunnelProcess.HasExited) { throw ('Tunel encerrou: ' + (Get-Content $tunErr -Raw -ErrorAction SilentlyContinue)) }
    $logs=(Get-Content $tunErr -Raw -ErrorAction SilentlyContinue) + "`n" + (Get-Content $tunOut -Raw -ErrorAction SilentlyContinue)
    if ($logs -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $publicUrl=$Matches[0];break }
    Start-Sleep -Milliseconds 500
  }
  if (-not $publicUrl) { throw ('Cloudflare nao retornou um link. Logs: ' + $tunErr) }
  Set-Content -Path $publicFile -Value $publicUrl -Encoding Ascii
  Write-Host ''
  Write-Host 'MESA ONLINE!' -ForegroundColor Green
  Write-Host ('Link publico: ' + $publicUrl) -ForegroundColor Cyan
  Write-Host 'Abra o VTT, entre em Servidor, crie uma sala e copie o convite completo (com ?room=...).'
  Write-Host 'O link acima abre o VTT, mas ainda nao indica uma sala especifica.'
  Write-Host 'O link e temporario e sera diferente na proxima abertura.'
  Write-Host ''
  Start-Process 'http://localhost:3000/'
  try { Set-Clipboard -Value $publicUrl; Write-Host 'Link base copiado para a area de transferencia.' } catch {}
  Write-Host 'PRESSIONE ENTER NESTA JANELA PARA DESLIGAR A MESA.' -ForegroundColor Yellow
  [void][Console]::ReadLine()
} catch {
  Write-Host ('ERRO: ' + $_.Exception.Message) -ForegroundColor Red
  Write-Host 'Confira sua conexao com a internet e se o Node.js esta instalado.'
  [void][Console]::ReadLine()
} finally {
  if ($tunnelProcess -and -not $tunnelProcess.HasExited) { Stop-Process -Id $tunnelProcess.Id -Force -ErrorAction SilentlyContinue }
  if ($serverProcess -and -not $serverProcess.HasExited) { Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue }
  Remove-Item $publicFile -Force -ErrorAction SilentlyContinue
  Write-Host 'Mesa encerrada. O link publico foi desativado.'
}
