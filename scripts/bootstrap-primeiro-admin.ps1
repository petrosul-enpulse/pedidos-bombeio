# Executar em terminal visível e privado depois de autenticar a Supabase CLI.
# Cria a identidade Auth inicial sem enviar e-mail e mostra a senha uma vez.
param(
  [string]$Email = 'lucas.reis@g4educacao.com',
  [switch]$GuardarSenhaProtegida
)

$ErrorActionPreference = 'Stop'
$projectRef = 'ggnninmbkhswqhxdtkow'
$baseUrl = 'https://' + $projectRef + '.supabase.co'
$emailNormalizado = $Email.Trim().ToLowerInvariant()
if ($emailNormalizado -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') {
  throw 'Informe um e-mail individual válido.'
}

$raw = & pnpm dlx supabase projects api-keys `
  --remote=$projectRef --reveal --output json --output-format json 2>$null
if ($LASTEXITCODE -ne 0) { throw 'Não foi possível obter a chave privada do projeto confirmado.' }
$secret = ($raw | ConvertFrom-Json) | Where-Object { $_.type -eq 'secret' } | Select-Object -First 1
if (-not $secret.api_key -or $secret.api_key -notlike 'sb_secret_*') {
  throw 'A chave privada do projeto não está disponível.'
}
$headers = @{ apikey = $secret.api_key; 'User-Agent' = 'enpulse-server-bootstrap/1.0' }
try {
  $existing = Invoke-RestMethod -Method Get -Headers $headers `
    -Uri ($baseUrl + '/auth/v1/admin/users?page=1&per_page=1000')
} catch {
  throw 'Não foi possível conferir as identidades existentes no Auth.'
}
if (@($existing.users | Where-Object { $_.email -and $_.email.ToLowerInvariant() -eq $emailNormalizado }).Count -gt 0) {
  throw 'Esse e-mail já existe no Auth. Não será criada nem redefinida outra senha.'
}

$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$password = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
$storePath = $null
if ($GuardarSenhaProtegida) {
  $storeDirectory = Join-Path $env:LOCALAPPDATA 'Enpulse'
  $storePath = Join-Path $storeDirectory 'primeiro-admin.dpapi'
  if (Test-Path -LiteralPath $storePath) {
    throw 'Já existe uma senha inicial protegida neste usuário Windows. Confira-a antes de repetir o bootstrap.'
  }
  New-Item -ItemType Directory -Path $storeDirectory -Force | Out-Null
  $encrypted = [System.Security.Cryptography.ProtectedData]::Protect(
    [Text.Encoding]::UTF8.GetBytes($password), $null,
    [System.Security.Cryptography.DataProtectionScope]::CurrentUser
  )
  [Convert]::ToBase64String($encrypted) | Set-Content -LiteralPath $storePath -Encoding ASCII
}
$body = @{
  email = $emailNormalizado
  password = $password
  email_confirm = $true
  app_metadata = @{ enpulse_bombeio = $true }
} | ConvertTo-Json -Compress
try {
  $created = Invoke-RestMethod -Method Post -Headers $headers `
    -Uri ($baseUrl + '/auth/v1/admin/users') -ContentType 'application/json' -Body $body
} catch {
  if ($storePath) { Remove-Item -LiteralPath $storePath -Force -ErrorAction SilentlyContinue }
  throw 'A identidade não foi criada. Consulte o Auth do projeto; nenhuma senha será exibida.'
}
if (-not $created.id -or $created.email.ToLowerInvariant() -ne $emailNormalizado) {
  throw 'A resposta do Auth não confirmou a identidade. Confira o projeto antes de tentar novamente.'
}
Write-Host ''
Write-Host ('Identidade criada: ' + $created.email)
Write-Host ('UUID: ' + $created.id)
if ($GuardarSenhaProtegida) {
  Write-Host ('Senha inicial protegida para o usuário Windows atual: ' + $storePath)
  Write-Host 'Revele a senha somente em terminal privado com scripts/revelar-senha-primeiro-admin.ps1.'
} else {
  Write-Host ('Senha inicial, exibição única: ' + $password)
  Write-Host 'Guarde a senha agora em um gerenciador seguro. Nunca a envie no chat ou no Git.'
}
Write-Host 'A ativação da conta ainda requer o vínculo inicial de administrador no banco.'
Remove-Variable raw, secret, headers, body, password, bytes -ErrorAction SilentlyContinue
