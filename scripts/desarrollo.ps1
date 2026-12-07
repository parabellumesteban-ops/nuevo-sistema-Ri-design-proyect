<#
.SYNOPSIS
  Entorno de DESARROLLO de RuizOS en Windows (para programar y probar; no es la versión comercial).

.DESCRIPTION
  Corre next dev, permite datos de demostración y muestra accesos rápidos de prueba. Para usar el
  sistema de verdad usa iniciar.cmd (modo producción). Uso:
    powershell -ExecutionPolicy Bypass -File scripts\desarrollo.ps1
  Hace, en orden:
    1. Revisa Node.js 24, pnpm 11 y Docker Desktop; instala con winget lo que falte.
    2. Instala las dependencias del proyecto (pnpm install) y repara las que estén rotas.
    3. Crea .env con llaves únicas si no existe. Un .env que ya existe no se modifica.
    4. Levanta PostgreSQL en Docker y aplica las migraciones.
    5. Pregunta cómo empezar: con tu propio administrador o con datos de demostración.
    6. Arranca el admin (http://localhost:3000), el portal (http://localhost:3001) y el simulador
       de Quentli, y abre el navegador.
  Es solo para esta computadora (uso local, pruebas o demostración). Para un servidor, sigue el README.

.PARAMETER Modo
  Qué hacer con los usuarios. Si no lo pasas, el script pregunta.
    continuar  Deja la base como está.
    propio     Crea tu propio administrador (solo si la base todavía no tiene uno).
    demo       Carga los datos ficticios de demostración. Borra usuarios, clientes, ventas y catálogo de la base local.
    reiniciar  Borra la base local completa y crea tu propio administrador.

.PARAMETER SoloPreparar
  Deja todo listo pero no arranca las apps.

.PARAMETER Reparar
  Borra todas las carpetas node_modules y reinstala las dependencias desde cero.

.PARAMETER SinNavegador
  No abre el navegador al arrancar.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\desarrollo.ps1
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\desarrollo.ps1 -Modo demo
#>
[CmdletBinding()]
param(
  [ValidateSet('continuar', 'propio', 'demo', 'reiniciar')]
  [string]$Modo,
  [switch]$SoloPreparar,
  [switch]$Reparar,
  [switch]$SinNavegador
)

# Los errores de programas externos se revisan con $LASTEXITCODE: en PowerShell 5.1, 'Stop' convierte
# cualquier línea de stderr en un error fatal.
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
# pnpm sugiere actualizar a otra versión mayor; el proyecto fija la suya en package.json.
$env:npm_config_update_notifier = 'false'
$Raiz = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Raiz

$AdminUrl = 'http://localhost:3000'
$PortalUrl = 'http://localhost:3001'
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

function Invoke-Externo([string]$Programa, [string[]]$Argumentos) {
  & $Programa @Argumentos
  if ($LASTEXITCODE -ne 0) { Stop-ConError "falló '$Programa $($Argumentos -join ' ')' (código $LASTEXITCODE)." }
}

# Igual que Invoke-Externo, pero solo muestra la salida si algo falla.
function Invoke-Silencioso([string]$Programa, [string[]]$Argumentos) {
  $salida = (& $Programa @Argumentos 2>&1 | Out-String)
  if ($LASTEXITCODE -ne 0) {
    Write-Host $salida
    Stop-ConError "falló '$Programa $($Argumentos -join ' ')' (código $LASTEXITCODE)."
  }
}

function Install-ConWinget([string]$Id, [string]$Nombre) {
  if (-not (Test-Comando 'winget')) {
    Stop-ConError "falta $Nombre y esta computadora no tiene winget. Instala $Nombre a mano y vuelve a correr scripts\desarrollo.ps1."
  }
  Write-Aviso "Instalando $Nombre con winget. Puede pedirte aceptar sus términos y dar permisos de administrador."
  & winget install --id $Id --exact --source winget
  if ($LASTEXITCODE -ne 0) { Stop-ConError "winget no pudo instalar $Nombre (código $LASTEXITCODE)." }
  Update-RutaSistema
}

function Get-VersionMayor([string]$Programa) {
  if (-not (Test-Comando $Programa)) { return 0 }
  $texto = (& $Programa --version 2>$null | Select-Object -Last 1)
  if ("$texto" -match '(\d+)\.') { return [int]$Matches[1] }
  return 0
}

function Test-DockerListo {
  & cmd.exe /d /c 'docker info >nul 2>&1'
  return ($LASTEXITCODE -eq 0)
}

function Test-DependenciasSanas {
  $muestras = @(
    'node_modules\dotenv-cli\package.json',
    'node_modules\turbo\package.json',
    'apps\admin\node_modules\next\package.json',
    'apps\portal\node_modules\next\package.json',
    'packages\quentli\node_modules\tsx\package.json'
  )
  foreach ($m in $muestras) {
    if (-not (Test-Path -LiteralPath (Join-Path $Raiz $m))) { return $false }
  }
  return $true
}

function Remove-NodeModules {
  $carpetas = @(Join-Path $Raiz 'node_modules')
  foreach ($grupo in 'apps', 'packages') {
    Get-ChildItem -LiteralPath (Join-Path $Raiz $grupo) -Directory | ForEach-Object {
      $carpetas += (Join-Path $_.FullName 'node_modules')
    }
  }
  foreach ($c in $carpetas) {
    # rmdir borra los enlaces de pnpm sin entrar en ellos; Remove-Item de PowerShell 5.1 los sigue
    # y podría borrar el código de los paquetes enlazados.
    if (Test-Path -LiteralPath $c) { & cmd.exe /d /c "rmdir /s /q `"$c`"" }
  }
}

function Get-NumeroAdmins {
  $r = & docker compose exec -T db psql -U ruiz -d ruiz -tAc "select count(*) from perfiles_staff where rol = 'admin' and activo"
  if ($LASTEXITCODE -ne 0) { Stop-ConError 'no pude consultar la base local.' }
  return [int]("$r".Trim())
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

function New-AdministradorPropio {
  Write-Host ''
  Write-Host '    Datos de tu administrador. Se guardan solo en la base local, no en archivos.'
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

  # init-admin lee estas variables antes que las de .env; se borran en cuanto termina.
  $env:INIT_ADMIN_NOMBRE = $nombre
  $env:INIT_ADMIN_EMAIL = $correo
  $env:INIT_ADMIN_PASSWORD = $clave
  try {
    $salida = (& pnpm db:init-admin 2>&1 | Out-String)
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

function Reset-BaseLocal {
  Write-Host ''
  Write-Aviso 'Esto borra la base local completa: usuarios, clientes, ventas, pagos y catálogo. No se puede deshacer.'
  $r = Read-Host -Prompt '    Escribe BORRAR para confirmar'
  if ($r -cne 'BORRAR') { Stop-ConError 'cancelado; la base quedó igual.' }
  Invoke-Silencioso 'docker' @('compose', 'down', '--volumes')
  Invoke-Silencioso 'pnpm' @('db:up')
  Invoke-Silencioso 'pnpm' @('db:migrate')
  Write-Bien 'Base borrada y creada de nuevo.'
}

Write-Host ''
Write-Host 'RuizOS: entorno de desarrollo (no es la versión comercial)' -ForegroundColor White
Write-Host "Carpeta: $Raiz"

# 1. Herramientas -------------------------------------------------------------------------------

Write-Paso 'Node.js 24'
if ((Get-VersionMayor 'node') -lt 24) {
  Install-ConWinget 'OpenJS.NodeJS.24' 'Node.js 24'
  if ((Get-VersionMayor 'node') -lt 24) {
    Stop-ConError 'Node.js 24 quedó instalado, pero esta ventana todavía no lo ve. Ciérrala y vuelve a correr scripts\desarrollo.ps1.'
  }
}
Write-Bien "Node.js $(& node --version)"

Write-Paso 'pnpm 11'
if ((Get-VersionMayor 'pnpm') -lt 11) {
  Write-Aviso 'Instalando pnpm 11 con npm...'
  Invoke-Externo 'npm' @('install', '--global', 'pnpm@11')
  Update-RutaSistema
  if ((Get-VersionMayor 'pnpm') -lt 11) {
    Stop-ConError 'pnpm quedó instalado, pero esta ventana todavía no lo ve. Ciérrala y vuelve a correr scripts\desarrollo.ps1.'
  }
}
Write-Bien "pnpm $(& pnpm --version | Select-Object -Last 1)"

Write-Paso 'Docker Desktop'
$dockerExe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
if (-not (Test-Comando 'docker')) {
  if (-not (Test-Path -LiteralPath $dockerExe)) {
    Install-ConWinget 'Docker.DockerDesktop' 'Docker Desktop'
    Write-Aviso 'Docker Desktop quedó instalado. Ábrelo una vez, acepta sus términos y reinicia Windows si te lo pide.'
    Write-Aviso 'Después vuelve a correr scripts\desarrollo.ps1.'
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
      Stop-ConError 'Docker no respondió en 4 minutos. Abre Docker Desktop, espera a que el motor esté corriendo y vuelve a correr scripts\desarrollo.ps1.'
    }
    Start-Sleep -Seconds 3
  }
}
Write-Bien 'Docker está corriendo.'

# 2. Dependencias -------------------------------------------------------------------------------

Write-Paso 'Dependencias del proyecto'
if ($Reparar) {
  Write-Aviso 'Borrando node_modules para reinstalar desde cero...'
  Remove-NodeModules
}
Invoke-Externo 'pnpm' @('install', '--frozen-lockfile')
if (-not (Test-DependenciasSanas)) {
  Write-Aviso 'Hay dependencias rotas (pasa al copiar el proyecto junto con node_modules). Reinstalando desde cero...'
  Remove-NodeModules
  Invoke-Externo 'pnpm' @('install', '--frozen-lockfile')
  if (-not (Test-DependenciasSanas)) { Stop-ConError 'las dependencias siguen incompletas después de reinstalar.' }
}
Write-Bien 'Dependencias listas.'

# 3. Configuración ------------------------------------------------------------------------------

Write-Paso 'Configuración (.env)'
if (Test-Path -LiteralPath (Join-Path $Raiz '.env')) {
  Write-Bien 'Ya existe .env; se usa tal cual.'
} else {
  Invoke-Silencioso 'node' @('scripts/setup-entorno.mjs', '--solo-env')
  Write-Bien 'Se creó .env con llaves únicas para esta computadora.'
  Write-Aviso 'Guarda una copia de .env en un lugar seguro: sin LLAVES_CIFRADO no se pueden leer los datos cifrados.'
}

# 4. Base de datos ------------------------------------------------------------------------------

Write-Paso 'Base de datos (PostgreSQL en Docker, puerto 5433)'
Invoke-Silencioso 'pnpm' @('db:up')
Invoke-Silencioso 'pnpm' @('db:migrate')
Write-Bien 'Base lista y con todas las migraciones.'

# 5. Usuarios -----------------------------------------------------------------------------------

Write-Paso 'Usuarios'
$admins = Get-NumeroAdmins
$preguntado = $false
if (-not $Modo) {
  $preguntado = $true
  if ($admins -gt 0) {
    Write-Host "    La base ya tiene $admins administrador(es) y sus datos."
    Write-Host '    [Enter] Seguir con los usuarios y datos actuales'
    Write-Host '    [D]     Cargar datos de demostración (borra usuarios, clientes, ventas y catálogo de esta base)'
    Write-Host '    [R]     Borrar la base completa y crear mi propio administrador'
    $r = (Read-Host -Prompt '    Elige').Trim().ToUpper()
    if ($r -eq 'D') { $Modo = 'demo' } elseif ($r -eq 'R') { $Modo = 'reiniciar' } else { $Modo = 'continuar' }
  } else {
    Write-Host '    La base no tiene administrador. ¿Cómo quieres empezar?'
    Write-Host '    [1] Con mi propio administrador (base vacía, para usarlo de verdad)'
    Write-Host '    [2] Con datos de demostración ficticios (para probar o mostrar el sistema)'
    do { $r = (Read-Host -Prompt '    Elige 1 o 2').Trim() } until ($r -eq '1' -or $r -eq '2')
    if ($r -eq '1') { $Modo = 'propio' } else { $Modo = 'demo' }
  }
}

$correoAdmin = $null
$cuentaNueva = $false
switch ($Modo) {
  'reiniciar' {
    Reset-BaseLocal
    $correoAdmin = New-AdministradorPropio
    $cuentaNueva = $true
  }
  'propio' {
    if ($admins -gt 0) {
      Write-Aviso 'La base ya tiene administrador; no se crea otro. Para empezar de cero usa la opción R (o -Modo reiniciar).'
    } else {
      $correoAdmin = New-AdministradorPropio
      $cuentaNueva = $true
    }
  }
  'demo' {
    if ($admins -gt 0 -and $preguntado -and -not (Confirm-Accion 'Se borrarán los usuarios y datos actuales de la base local. ¿Seguro?')) {
      Stop-ConError 'cancelado; la base quedó igual.'
    }
    Invoke-Silencioso 'pnpm' @('db:seed')
    Write-Bien 'Datos de demostración cargados.'
    $cuentaNueva = $true
  }
  default { Write-Bien 'Se conservan los usuarios y datos actuales.' }
}

# 6. Arranque -----------------------------------------------------------------------------------

Write-Paso 'Listo'
Write-Host "    Admin:  $AdminUrl"
Write-Host "    Portal: $PortalUrl"
if ($correoAdmin) {
  Write-Host "    Entra al admin con $correoAdmin y la contraseña que escribiste."
} elseif ($Modo -eq 'demo') {
  Write-Host '    Admin: botón "Autocompletar admin demo" en la pantalla de inicio de sesión.'
  Write-Host '    Portal: botón "Autocompletar cuenta demo".'
}
if ($cuentaNueva) {
  Write-Host '    En el primer inicio de sesión el admin te pide activar la verificación en dos pasos:'
  Write-Host '    escanea el código QR con Google Authenticator, Microsoft Authenticator o similar,'
  Write-Host '    y después cambia la contraseña inicial.'
}
Write-Host '    Usa siempre "localhost" (no 127.0.0.1): el inicio de sesión rechaza esa dirección.'

if ($SoloPreparar) {
  Write-Host ''
  Write-Host '    Todo preparado. Para arrancar, vuelve a correr scripts\desarrollo.ps1.'
  exit 0
}

$ocupado = Get-NetTCPConnection -State Listen -LocalPort 3000, 3001 -ErrorAction SilentlyContinue
if ($ocupado) {
  Write-Aviso 'Los puertos 3000 o 3001 ya están en uso: parece que RuizOS ya está corriendo en otra ventana.'
  if (-not $SinNavegador) { Start-Process $AdminUrl }
  exit 0
}

if (-not $SinNavegador) {
  # Abre el navegador cuando el admin ya responde.
  $null = Start-Job -ArgumentList $AdminUrl -ScriptBlock {
    param($url)
    $limite = (Get-Date).AddMinutes(5)
    while ((Get-Date) -lt $limite) {
      try {
        $null = Invoke-WebRequest -Uri "$url/login" -UseBasicParsing -TimeoutSec 60
        Start-Process $url
        return
      } catch {
        Start-Sleep -Seconds 2
      }
    }
  }
}

Write-Host ''
Write-Host '    Arrancando. La primera carga tarda unos segundos. Para detener todo: Ctrl+C.' -ForegroundColor Cyan
& pnpm exec turbo run dev mock
exit $LASTEXITCODE
