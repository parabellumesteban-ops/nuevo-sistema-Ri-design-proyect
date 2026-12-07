<#
.SYNOPSIS
  Instala y arranca RuizOS en modo producción en esta computadora (versión comercial).

.DESCRIPTION
  Usa el mismo stack que un servidor (docker-compose.prod.yml con el perfil tls): compilación de
  producción, HTTPS con Caddy, rol de base de datos de mínimo privilegio, tareas programadas y
  respaldos diarios. No carga datos de demostración ni muestra accesos rápidos de prueba: el
  personal entra con su contraseña y con verificación en dos pasos obligatoria.

  Solo necesita Docker Desktop (lo instala con winget si falta). La configuración queda en
  .env.produccion (llaves generadas en esta computadora; nunca se versiona) y los datos en los
  volúmenes de Docker del proyecto "ruizos" y en la carpeta .produccion\.

  La primera vez:
    1. Genera .env.produccion con llaves únicas.
    2. Compila las imágenes (tarda varios minutos).
    3. Crea tu administrador: nombre, correo y contraseña. La contraseña se escribe oculta y no
       se guarda en ningún archivo.
    4. Arranca todo y ofrece instalar el certificado local para que el navegador confíe en
       https://admin.localhost y https://portal.localhost.
  Las siguientes veces solo arranca lo que esté apagado. RuizOS sigue corriendo aunque cierres la
  ventana y vuelve a arrancar con Docker Desktop.

.PARAMETER Detener
  Apaga RuizOS. Los datos se conservan.

.PARAMETER Recompilar
  Vuelve a compilar las imágenes con el código actual antes de arrancar (después de actualizar).

.PARAMETER SinNavegador
  No abre en el navegador la página pública ni el panel interno al terminar.

.EXAMPLE
  .\iniciar.cmd
.EXAMPLE
  .\iniciar.cmd -Detener
#>
[CmdletBinding()]
param(
  [switch]$Detener,
  [switch]$Recompilar,
  [switch]$SinNavegador
)

# Los errores de programas externos se revisan con $LASTEXITCODE: en PowerShell 5.1, 'Stop' convierte
# cualquier línea de stderr en un error fatal.
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Raiz = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Raiz

$Proyecto = 'ruizos'
$ArchivoEnv = '.env.produccion'
$RutaEnv = Join-Path $Raiz $ArchivoEnv
$CarpetaDatos = Join-Path $Raiz '.produccion'
$AdminUrl = 'https://admin.localhost'
$PortalUrl = 'https://portal.localhost'
$LongitudMinimaClave = 12

function Write-Paso([string]$Texto) { Write-Host ''; Write-Host "==> $Texto" -ForegroundColor Cyan }
function Write-Bien([string]$Texto) { Write-Host "    $Texto" -ForegroundColor Green }
function Write-Aviso([string]$Texto) { Write-Host "    $Texto" -ForegroundColor Yellow }

function Stop-ConError([string]$Texto) {
  Write-Host ''
  Write-Host "No se pudo continuar: $Texto" -ForegroundColor Red
  exit 1
}

function Test-Comando([string]$Nombre) {
  return [bool](Get-Command $Nombre -ErrorAction SilentlyContinue)
}

function Update-RutaSistema {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Install-ConWinget([string]$Id, [string]$Nombre) {
  if (-not (Test-Comando 'winget')) {
    Stop-ConError "falta $Nombre y esta computadora no tiene winget. Instala $Nombre a mano y vuelve a abrir iniciar.cmd."
  }
  Write-Aviso "Instalando $Nombre con winget. Puede pedirte aceptar sus términos y dar permisos de administrador."
  & winget install --id $Id --exact --source winget
  if ($LASTEXITCODE -ne 0) { Stop-ConError "winget no pudo instalar $Nombre (código $LASTEXITCODE)." }
  Update-RutaSistema
}

function Test-DockerListo {
  & cmd.exe /d /c 'docker info >nul 2>&1'
  return ($LASTEXITCODE -eq 0)
}

# docker compose con la configuración de producción de este equipo.
function Invoke-Compose([string[]]$Argumentos) {
  & docker compose -p $Proyecto --env-file $ArchivoEnv -f docker-compose.prod.yml --profile tls @Argumentos
}

function Invoke-ComposeSeguro([string[]]$Argumentos, [string]$Que) {
  Invoke-Compose $Argumentos
  if ($LASTEXITCODE -ne 0) { Stop-ConError "$Que (código $LASTEXITCODE)." }
}

# Compila la versión confirmada en git (HEAD), nunca los cambios a medias de la carpeta. Sin git
# (por ejemplo, un .zip descargado) compila la carpeta tal cual.
function Build-Imagenes {
  $commit = (& git -C $Raiz rev-parse --short HEAD 2>$null)
  if ($LASTEXITCODE -ne 0 -or -not $commit) {
    Write-Aviso 'Esta carpeta no es un repositorio git: se compila tal cual.'
    Invoke-ComposeSeguro @('build') 'falló la compilación'
    return
  }
  Write-Aviso "Se compila la versión confirmada en git ($commit)."
  if (& git -C $Raiz status --porcelain --untracked-files=no 2>$null) {
    Write-Aviso 'Los cambios sin commit de esta carpeta no se incluyen.'
  }
  $tar = Join-Path $CarpetaDatos 'codigo.tar'
  & git -C $Raiz archive --format=tar -o $tar HEAD
  if ($LASTEXITCODE -ne 0) { Stop-ConError 'no pude empaquetar el código desde git.' }
  $fallo = $false
  $objetivos = [ordered]@{ 'migrator' = 'ruizos-migrator:local'; 'runner' = 'ruizos-app:local' }
  foreach ($objetivo in $objetivos.Keys) {
    # cmd.exe pasa el .tar byte a byte; las tuberías de PowerShell 5.1 lo corromperían.
    & cmd.exe /d /c "docker build --target $objetivo -t $($objetivos[$objetivo]) - < `"$tar`""
    if ($LASTEXITCODE -ne 0) { $fallo = $true; break }
  }
  Remove-Item -LiteralPath $tar -ErrorAction SilentlyContinue
  if ($fallo) { Stop-ConError 'falló la compilación (mira el mensaje de arriba).' }
}

function New-Secreto([int]$Bytes, [string]$Formato) {
  $datos = New-Object byte[] $Bytes
  $generador = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generador.GetBytes($datos) } finally { $generador.Dispose() }
  switch ($Formato) {
    'base64' { return [Convert]::ToBase64String($datos) }
    'base64url' { return [Convert]::ToBase64String($datos).TrimEnd('=').Replace('+', '-').Replace('/', '_') }
    default { return -join ($datos | ForEach-Object { $_.ToString('x2') }) }
  }
}

function New-ConfiguracionProduccion {
  $pg = New-Secreto 24 'base64url'
  $app = New-Secreto 24 'base64url'
  $lineas = @(
    '# RuizOS en modo producción en esta computadora. Lo generó scripts/iniciar.ps1.',
    '# Contiene secretos: guarda una copia en un lugar seguro y fuera de esta computadora.',
    '# Sin LLAVES_CIFRADO y LLAVE_HMAC no se pueden leer los datos cifrados (CURP, RFC, documentos).',
    'NODE_ENV=production',
    "RUIZ_ENV_FILE=$ArchivoEnv",
    '',
    '# Base de datos (solo accesible dentro de Docker). Las apps usan el rol de mínimo privilegio ruiz_app.',
    'POSTGRES_USER=ruiz',
    'POSTGRES_DB=ruiz',
    "POSTGRES_PASSWORD=$pg",
    "APP_DB_PASSWORD=$app",
    "DATABASE_URL_MIGRACIONES=postgres://ruiz:$pg@db:5432/ruiz",
    "DATABASE_URL=postgres://ruiz_app:$app@db:5432/ruiz",
    '',
    '# Direcciones (HTTPS con Caddy y certificado local).',
    "ADMIN_URL=$AdminUrl",
    "PORTAL_URL=$PortalUrl",
    'ADMIN_DOMAIN=admin.localhost',
    'PORTAL_DOMAIN=portal.localhost',
    '# Caddy solo escucha en esta computadora (no en la red local).',
    'CADDY_ESCUCHA=127.0.0.1:',
    'ADMIN_PORT=3300',
    'PORTAL_PORT=3301',
    'TRUST_CLOUDFLARE=false',
    '',
    '# Llaves de esta instalación.',
    "BETTER_AUTH_SECRET=$(New-Secreto 32 'base64url')",
    "LLAVES_CIFRADO=v1:$(New-Secreto 32 'base64')",
    "LLAVE_HMAC=$(New-Secreto 32 'base64')",
    "CRON_SECRET=$(New-Secreto 32 'hex')",
    "STORAGE_URL_SECRET=$(New-Secreto 32 'base64url')",
    "BACKUP_EXPORT_PASSPHRASE=$(New-Secreto 24 'base64url')",
    '',
    '# Documentos y respaldos (cifrados en reposo).',
    'STORAGE_PROVIDER=local',
    'STORAGE_LOCAL_DIR=.storage',
    'BACKUP_DIR=.backups',
    'STORAGE_ENCRYPT_AT_REST=true',
    'STORAGE_HOST_DIR=./.produccion/storage',
    'BACKUP_HOST_DIR=./.produccion/backups',
    '',
    '# Pagos en línea con Quentli: PENDIENTE de la cuenta productiva de la empresa.',
    '# Mientras tanto los cobros en línea no funcionan (dominio .invalid: no sale ninguna petición).',
    '# Reemplaza las tres líneas con los datos de Quentli y vuelve a abrir iniciar.cmd.',
    'QUENTLI_API_URL=https://quentli.invalid',
    'QUENTLI_API_KEY=PENDIENTE-cuenta-productiva-de-Quentli',
    "QUENTLI_WEBHOOK_SECRET=$(New-Secreto 24 'hex')",
    '',
    '# Correo: PENDIENTE del servidor SMTP de la empresa. Mientras tanto los correos (invitaciones,',
    '# recuperación de contraseña, alertas) solo quedan en el registro: docker compose -p ruizos logs admin',
    '# Para enviarlos de verdad, quita ALLOW_CONSOLE_EMAIL y completa SMTP_* (o RESEND_API_KEY).',
    'ALLOW_CONSOLE_EMAIL=true',
    'EMAIL_FROM=Ruiz Inmobiliaria <no-responder@ruiz.local>',
    '# SMTP_HOST=',
    '# SMTP_PORT=587',
    '# SMTP_USER=',
    '# SMTP_PASS=',
    '# SMTP_SECURE=false',
    '# ALERTA_EMAIL=',
    '',
    '# Privacidad.',
    'AVISO_PRIVACIDAD_VERSION=JU-FO-001 REV 1',
    '# RETENCION_MESES_INACTIVIDAD queda vacío hasta que lo confirme el área legal.',
    '',
    '# MinIO no se usa (perfil minio apagado), pero docker-compose.prod.yml exige estas variables.',
    "MINIO_ROOT_USER=ruiz-$(New-Secreto 6 'hex')",
    "MINIO_ROOT_PASSWORD=$(New-Secreto 24 'base64url')"
  )
  # Sin BOM y con LF: el lector de env_file de Docker no ignora el BOM.
  [IO.File]::WriteAllText($RutaEnv, (($lineas -join "`n") + "`n"), (New-Object Text.UTF8Encoding $false))
}

function Read-Clave([string]$Pregunta) {
  $segura = Read-Host -Prompt $Pregunta -AsSecureString
  $puntero = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($puntero) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($puntero) }
}

function Confirm-Accion([string]$Pregunta) {
  $r = (Read-Host -Prompt "    $Pregunta (s/N)").Trim().ToLower()
  return ($r -eq 's' -or $r -eq 'si' -or $r -eq 'sí')
}

function Get-NumeroAdmins {
  $tabla = Invoke-Compose @('exec', '-T', 'db', 'psql', '-U', 'ruiz', '-d', 'ruiz', '-tAc', "select to_regclass('public.perfiles_staff') is not null")
  if ($LASTEXITCODE -ne 0) { Stop-ConError 'no pude consultar la base de datos.' }
  if ("$tabla".Trim() -ne 't') { return 0 }
  $r = Invoke-Compose @('exec', '-T', 'db', 'psql', '-U', 'ruiz', '-d', 'ruiz', '-tAc', "select count(*) from perfiles_staff where rol = 'admin' and activo")
  if ($LASTEXITCODE -ne 0) { Stop-ConError 'no pude consultar la base de datos.' }
  return [int]("$r".Trim())
}

function New-AdministradorInicial {
  Write-Host ''
  Write-Host '    Crea tu cuenta de administrador. La contraseña se escribe oculta y no se guarda en archivos.'
  $nombre = (Read-Host -Prompt '    Nombre completo').Trim()
  if (-not $nombre) { $nombre = 'Administrador Principal' }
  do {
    $correo = (Read-Host -Prompt '    Correo').Trim().ToLower()
  } until ($correo -match '^[^@\s]+@[^@\s]+\.[^@\s]+$')
  while ($true) {
    $clave = Read-Clave "    Contraseña (mínimo $LongitudMinimaClave caracteres)"
    if ($clave.Length -lt $LongitudMinimaClave) { Write-Aviso "Debe tener al menos $LongitudMinimaClave caracteres."; continue }
    $repetida = Read-Clave '    Repite la contraseña'
    if ($clave -cne $repetida) { Write-Aviso 'No coinciden. Intenta de nuevo.'; continue }
    break
  }

  # Se pasan al contenedor como variables de este proceso (-e NOMBRE sin valor): no tocan el disco
  # ni la línea de comandos, y se borran al terminar.
  $env:INIT_ADMIN_NOMBRE = $nombre
  $env:INIT_ADMIN_EMAIL = $correo
  $env:INIT_ADMIN_PASSWORD = $clave
  try {
    $salida = (Invoke-Compose @('run', '--rm', '-e', 'INIT_ADMIN_NOMBRE', '-e', 'INIT_ADMIN_EMAIL', '-e', 'INIT_ADMIN_PASSWORD', 'migrate') 2>&1 | Out-String)
    $codigo = $LASTEXITCODE
  } finally {
    Remove-Item Env:INIT_ADMIN_NOMBRE, Env:INIT_ADMIN_EMAIL, Env:INIT_ADMIN_PASSWORD -ErrorAction SilentlyContinue
    $clave = $null
    $repetida = $null
  }
  if ($codigo -ne 0 -or $salida -notmatch '"creado":\s*true') {
    Write-Host $salida
    Stop-ConError 'no se creó el administrador (mira el mensaje de arriba).'
  }
  Write-Bien "Administrador creado: $correo"
  return $correo
}

function Wait-Servicios {
  $limite = (Get-Date).AddMinutes(5)
  while ($true) {
    $estado = @{}
    foreach ($linea in (Invoke-Compose @('ps', '--all', '--format', '{{.Service}}|{{.State}}|{{.Health}}|{{.ExitCode}}'))) {
      $p = "$linea".Split('|')
      if ($p.Count -ge 4) { $estado[$p[0]] = $p }
    }
    if ($estado['migrate'] -and $estado['migrate'][1] -eq 'exited' -and $estado['migrate'][3] -ne '0') {
      Invoke-Compose @('logs', '--tail', '40', 'migrate')
      Stop-ConError 'fallaron las migraciones (mira el registro de arriba).'
    }
    $listos = ($estado['admin'] -and $estado['admin'][2] -eq 'healthy') -and
      ($estado['portal'] -and $estado['portal'][2] -eq 'healthy') -and
      ($estado['caddy'] -and $estado['caddy'][1] -eq 'running')
    if ($listos) { return }
    if ((Get-Date) -gt $limite) {
      Invoke-Compose @('ps', '--all')
      Invoke-Compose @('logs', '--tail', '30', 'admin', 'portal', 'caddy')
      Stop-ConError 'los servicios no quedaron listos en 5 minutos (mira el estado y el registro de arriba).'
    }
    Start-Sleep -Seconds 3
  }
}

function Install-CertificadoLocal {
  $ruta = Join-Path $CarpetaDatos 'certificado-raiz-local.crt'
  $limite = (Get-Date).AddSeconds(60)
  do {
    Invoke-Compose @('cp', 'caddy:/data/caddy/pki/authorities/local/root.crt', $ruta) *> $null
    if (Test-Path -LiteralPath $ruta) { break }
    Start-Sleep -Seconds 2
  } while ((Get-Date) -lt $limite)
  if (-not (Test-Path -LiteralPath $ruta)) {
    Write-Aviso 'No encontré el certificado local de Caddy; el navegador mostrará una advertencia de seguridad.'
    return
  }
  $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 $ruta
  if (Get-ChildItem Cert:\CurrentUser\Root | Where-Object { $_.Thumbprint -eq $cert.Thumbprint }) {
    Write-Bien 'El navegador ya confía en el certificado local.'
    return
  }
  Write-Host ''
  Write-Host '    Para que el navegador abra https://admin.localhost sin advertencias hay que confiar en la'
  Write-Host '    autoridad de certificados local que creó esta instalación (solo emite para *.localhost en'
  Write-Host '    esta computadora). Windows te pedirá confirmarlo en una ventana aparte.'
  if (-not (Confirm-Accion 'Instalar el certificado local para tu usuario de Windows?')) {
    Write-Aviso 'Sin instalar: el navegador mostrará una advertencia. Puedes instalarlo después volviendo a abrir iniciar.cmd.'
    return
  }
  try {
    $null = Import-Certificate -FilePath $ruta -CertStoreLocation Cert:\CurrentUser\Root -ErrorAction Stop
    Write-Bien 'Certificado instalado. Si el navegador ya estaba abierto, ciérralo y vuelve a abrirlo.'
  } catch {
    Write-Aviso 'No se instaló el certificado; el navegador mostrará una advertencia de seguridad.'
  }
}

Write-Host ''
Write-Host 'RuizOS: versión comercial en esta computadora' -ForegroundColor White
Write-Host "Carpeta: $Raiz"

# 1. Docker ---------------------------------------------------------------------------------------

Write-Paso 'Docker Desktop'
$dockerExe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
if (-not (Test-Comando 'docker')) {
  if (-not (Test-Path -LiteralPath $dockerExe)) {
    Install-ConWinget 'Docker.DockerDesktop' 'Docker Desktop'
    Write-Aviso 'Docker Desktop quedó instalado. Ábrelo una vez, acepta sus términos y reinicia Windows si te lo pide.'
    Write-Aviso 'Después vuelve a abrir iniciar.cmd.'
    exit 2
  }
  Update-RutaSistema
}
if (-not (Test-DockerListo)) {
  if (Test-Path -LiteralPath $dockerExe) {
    Write-Aviso 'Abriendo Docker Desktop (puede tardar un par de minutos)...'
    Start-Process -FilePath $dockerExe
  }
  $limite = (Get-Date).AddMinutes(4)
  while (-not (Test-DockerListo)) {
    if ((Get-Date) -gt $limite) {
      Stop-ConError 'Docker no respondió en 4 minutos. Abre Docker Desktop, espera a que el motor esté corriendo y vuelve a abrir iniciar.cmd.'
    }
    Start-Sleep -Seconds 3
  }
}
Write-Bien 'Docker está corriendo.'

if ($Detener) {
  if (Test-Path -LiteralPath $RutaEnv) {
    Write-Paso 'Apagando RuizOS (los datos se conservan)'
    Invoke-ComposeSeguro @('down') 'no se pudo apagar'
    Write-Bien 'Apagado.'
  } else {
    Write-Bien 'RuizOS no está instalado en esta carpeta.'
  }
  exit 0
}

# 2. Configuración --------------------------------------------------------------------------------

Write-Paso "Configuración ($ArchivoEnv)"
foreach ($c in @($CarpetaDatos, (Join-Path $CarpetaDatos 'storage'), (Join-Path $CarpetaDatos 'backups'))) {
  if (-not (Test-Path -LiteralPath $c)) { $null = New-Item -ItemType Directory -Path $c }
}
if (Test-Path -LiteralPath $RutaEnv) {
  Write-Bien "Ya existe $ArchivoEnv; se usa tal cual."
} else {
  New-ConfiguracionProduccion
  Write-Bien "Se creó $ArchivoEnv con llaves únicas para esta instalación."
  Write-Aviso "Guarda una copia de $ArchivoEnv fuera de esta computadora: sin sus llaves no se pueden leer los datos cifrados."
}

# 3. Imágenes -------------------------------------------------------------------------------------

Write-Paso 'Compilación de producción'
& cmd.exe /d /c 'docker image inspect ruizos-app:local ruizos-migrator:local >nul 2>&1'
if ($LASTEXITCODE -ne 0 -or $Recompilar) {
  Write-Aviso 'Compilando las imágenes. La primera vez tarda varios minutos.'
  Build-Imagenes
}
Write-Bien 'Imágenes listas.'

# 4. Base de datos y administrador ----------------------------------------------------------------

Write-Paso 'Base de datos'
Invoke-ComposeSeguro @('up', '-d', '--wait', 'db') 'no arrancó la base de datos'
Write-Bien 'Base de datos corriendo (solo accesible dentro de Docker).'

$correoAdmin = $null
if ((Get-NumeroAdmins) -eq 0) {
  Write-Paso 'Primer administrador'
  $correoAdmin = New-AdministradorInicial
}

# 5. Arranque -------------------------------------------------------------------------------------

Write-Paso 'Arrancando admin, portal, tareas programadas y HTTPS'
Invoke-ComposeSeguro @('up', '-d') 'no arrancaron los servicios'
Wait-Servicios
Write-Bien 'Todo está corriendo.'

Write-Paso 'Certificado HTTPS local'
Install-CertificadoLocal

Write-Paso 'Listo'
Write-Host "    Página pública (clientes y prospectos): $PortalUrl"
Write-Host "    Panel interno (personal de Ruiz):       $AdminUrl"
if ($correoAdmin) {
  Write-Host "    Entra con $correoAdmin. La primera vez el sistema te pide activar la verificación en"
  Write-Host '    dos pasos (escanea el QR con Google Authenticator, Microsoft Authenticator o similar,'
  Write-Host '    y guarda los códigos de respaldo) y cambiar la contraseña inicial.'
}
Write-Host '    RuizOS sigue corriendo aunque cierres esta ventana. Para apagarlo: iniciar.cmd -Detener'
Write-Host ''
Write-Aviso 'Pendiente para operar con clientes reales:'
Write-Aviso "  - Pagos en línea: faltan las credenciales productivas de Quentli ($ArchivoEnv)."
Write-Aviso "  - Correo: falta el servidor SMTP; hoy los correos solo quedan en el registro ($ArchivoEnv)."

if (-not $SinNavegador) {
  # Abre las dos caras del sistema; el panel interno se abre al final para quedar al frente.
  Start-Process $PortalUrl
  Start-Sleep -Seconds 1
  Start-Process $AdminUrl
}
exit 0
