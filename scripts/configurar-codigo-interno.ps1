# Executar em um terminal privado, com a URL e a chave service_role do projeto
# Enpulse no ambiente local. O código é lido oculto e nunca entra no Git.
$ErrorActionPreference = 'Stop'
$urlText = $env:NEXT_PUBLIC_SUPABASE_URL
$serviceKey = $env:SUPABASE_PLATFORM_SERVICE_ROLE_KEY
$expectedRef = $env:ENPULSE_SUPABASE_PROJECT_REF
if (-not $urlText -or -not $serviceKey -or -not $expectedRef) {
  throw 'Defina NEXT_PUBLIC_SUPABASE_URL, SUPABASE_PLATFORM_SERVICE_ROLE_KEY e ENPULSE_SUPABASE_PROJECT_REF apenas neste terminal.'
}
$projectUrl = [Uri]$urlText
if ($projectUrl.Scheme -ne 'https' -or
    $projectUrl.Host -ne ($expectedRef + '.supabase.co')) {
  throw 'A URL não corresponde à referência do projeto Enpulse esperada.'
}

$secureCode = Read-Host 'Código interno de seis dígitos' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureCode)
try {
  $code = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  if ($code -cnotmatch '^[0-9]{6}$') {
    throw 'O código deve conter exatamente seis dígitos.'
  }
  $body = @{ p_codigo = $code } | ConvertTo-Json -Compress
  $headers = @{
    apikey = $serviceKey
    Authorization = 'Bearer ' + $serviceKey
    'Content-Profile' = 'enpulse_bombeio'
    'Accept-Profile' = 'enpulse_bombeio'
  }
  try {
    $version = Invoke-RestMethod -Method Post `
      -Uri ($urlText.TrimEnd('/') + '/rest/v1/rpc/configurar_codigo_interno') `
      -Headers $headers -ContentType 'application/json' -Body $body
  } catch {
    throw 'Falha ao configurar o código. Confira projeto, migração, schema exposto e credenciais pelo painel; nenhum código foi impresso.'
  }
  if ($version -isnot [int] -and $version -isnot [long]) {
    throw 'Resposta inesperada do banco ao configurar o código.'
  }
  Write-Host ('Código configurado no projeto ' + $expectedRef + '; versão ' + $version + '.')
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  Remove-Variable code, body, secureCode -ErrorAction SilentlyContinue
}
