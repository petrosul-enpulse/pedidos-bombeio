# Execute somente em um terminal privado do mesmo usuário Windows que fez o bootstrap.
# Nunca execute com redirecionamento de saída para logs ou ferramentas de automação.
param([switch]$ApagarAposExibir)

$ErrorActionPreference = 'Stop'
$storePath = Join-Path (Join-Path $env:LOCALAPPDATA 'Enpulse') 'primeiro-admin.dpapi'
if (-not (Test-Path -LiteralPath $storePath)) {
  throw 'Senha inicial protegida não encontrada para este usuário Windows.'
}
$encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $storePath -Raw).Trim())
$plain = [System.Security.Cryptography.ProtectedData]::Unprotect(
  $encrypted, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser
)
try {
  Write-Host ('Senha inicial do primeiro administrador: ' + [Text.Encoding]::UTF8.GetString($plain))
  Write-Host 'Guarde-a em um gerenciador de senhas. Não a envie no chat nem a salve no Git.'
  if ($ApagarAposExibir) {
    Remove-Item -LiteralPath $storePath -Force
    Write-Host 'Cópia protegida local removida.'
  }
} finally {
  [Array]::Clear($plain, 0, $plain.Length)
}
