#!/usr/bin/env bash
# =============================================================================
# Instalador de RuizOS para una PC dedicada con Ubuntu Server 24.04 LTS y Cockpit.
#
# Uso, desde la carpeta del repositorio (recomendado: /opt/ruizos):
#   sudo bash deploy/ubuntu/instalar.sh
#
# Qué hace. Se puede volver a correr: lo que ya está hecho se respeta.
#   1. Instala Docker Engine (repositorio oficial de Docker), Cockpit, git y smartmontools.
#   2. Seguridad (deploy/endurecer-servidor-linux.sh): firewall con 80/443 abiertos y SSH y Cockpit
#      solo desde la red de la oficina, fail2ban, reloj sincronizado y parches automáticos.
#   3. La primera vez pide los dominios y genera .env.produccion con llaves únicas.
#   4. Compila las imágenes, crea el primer administrador y deja RuizOS como servicio "ruizos",
#      que arranca solo al prender la PC.
#   5. Instala el comando "ruizos" y la copia automática de respaldos al conectar un USB RUIZRESP.
#
# Opciones (sirven para instalar sin preguntas):
#   --dominio-portal <dominio>  dirección pública del portal de clientes (ej. clientes.tuempresa.com)
#   --dominio-admin <dominio>   dirección del panel interno (ej. admin.tuempresa.com)
#   --red-local <CIDR>          red de la oficina; por omisión se detecta (ej. 192.168.1.0/24)
#   --panel-abierto             el panel interno se puede abrir desde cualquier red, no solo la oficina
#   --sin-endurecer             no toca firewall ni SSH (si ya los administras tú)
#   --recompilar                vuelve a compilar las imágenes aunque ya existan
#   --solo-configuracion        solo genera .env.produccion y termina (no necesita root ni Ubuntu)
# =============================================================================
set -euo pipefail

RAIZ=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
ARCHIVO_ENV=.env.produccion
RUTA_ENV="$RAIZ/$ARCHIVO_ENV"
DOMINIO_PORTAL=""
DOMINIO_ADMIN=""
RED_LOCAL=""
PANEL_ABIERTO=no
ENDURECER=si
RECOMPILAR=no
SOLO_CONFIGURACION=no

paso() { printf '\n==> %s\n' "$*"; }
bien() { printf '    %s\n' "$*"; }
aviso() { printf '    AVISO: %s\n' "$*" >&2; }
fallar() {
  printf '\nNo se pudo continuar: %s\n' "$*" >&2
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dominio-portal) DOMINIO_PORTAL="${2:?Falta el dominio tras --dominio-portal}"; shift 2 ;;
    --dominio-admin) DOMINIO_ADMIN="${2:?Falta el dominio tras --dominio-admin}"; shift 2 ;;
    --red-local) RED_LOCAL="${2:?Falta la red tras --red-local}"; shift 2 ;;
    --panel-abierto) PANEL_ABIERTO=si; shift ;;
    --sin-endurecer) ENDURECER=no; shift ;;
    --recompilar) RECOMPILAR=si; shift ;;
    --solo-configuracion) SOLO_CONFIGURACION=si; shift ;;
    -h | --help | --ayuda)
      sed -n '2,25p' "$0"
      exit 0
      ;;
    *) fallar "opción desconocida: $1 (usa --ayuda)" ;;
  esac
done

# --- Utilidades -----------------------------------------------------------------

aleatorio_b64() { head -c "$1" /dev/urandom | base64 -w0; }
aleatorio_b64url() { aleatorio_b64 "$1" | tr '+/' '-_' | tr -d '='; }
aleatorio_hex() { head -c "$1" /dev/urandom | od -An -tx1 -v | tr -d ' \n'; }

es_dominio() {
  [[ $1 =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ && $1 != *localhost ]]
}

es_cidr() {
  [[ $1 =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})/([0-9]{1,2})$ ]] || return 1
  local i
  for i in 1 2 3 4; do ((BASH_REMATCH[i] <= 255)) || return 1; done
  ((BASH_REMATCH[5] <= 32))
}

# 192.168.1.50 24 -> 192.168.1.0
direccion_de_red() {
  local IFS=. a b c d
  read -r a b c d <<<"$1"
  local n=$(((a << 24) | (b << 16) | (c << 8) | d))
  local mascara=$((($2 == 0) ? 0 : ((0xFFFFFFFF << (32 - $2)) & 0xFFFFFFFF)))
  n=$((n & mascara))
  printf '%d.%d.%d.%d' $(((n >> 24) & 255)) $(((n >> 16) & 255)) $(((n >> 8) & 255)) $((n & 255))
}

interfaz_principal() {
  ip -4 route show default 2>/dev/null | awk '{for (i = 1; i <= NF; i++) if ($i == "dev") { print $(i + 1); exit }}'
}

ip_local() {
  local interfaz
  interfaz=$(interfaz_principal)
  [[ -n $interfaz ]] || return 0
  ip -4 -o addr show dev "$interfaz" scope global | awk '{split($4, p, "/"); print p[1]; exit}'
}

detectar_red_local() {
  local interfaz cidr
  interfaz=$(interfaz_principal)
  [[ -n $interfaz ]] || return 0
  cidr=$(ip -4 -o addr show dev "$interfaz" scope global | awk '{print $4; exit}')
  [[ -n $cidr ]] || return 0
  printf '%s/%s' "$(direccion_de_red "${cidr%/*}" "${cidr#*/}")" "${cidr#*/}"
}

preguntar_dominio() {
  local pregunta=$1 sugerido=$2 respuesta
  while :; do
    read -r -p "    $pregunta${sugerido:+ [$sugerido]}: " respuesta
    respuesta=${respuesta:-$sugerido}
    respuesta=${respuesta,,}
    es_dominio "$respuesta" && { printf '%s' "$respuesta"; return; }
    aviso 'Escribe solo el dominio, sin https:// ni diagonales (ej. clientes.tuempresa.com).' >&2
  done
}

# --- 3. Configuración (.env.produccion) -----------------------------------------------

generar_configuracion() {
  if [[ -z $DOMINIO_PORTAL || -z $DOMINIO_ADMIN ]]; then
    bien 'Los clientes entrarán al portal con una dirección propia y el personal al panel con otra.'
    bien 'Usa subdominios del dominio de la empresa; la página web actual no se toca.'
    [[ -n $DOMINIO_PORTAL ]] || DOMINIO_PORTAL=$(preguntar_dominio 'Dirección del portal de clientes (ej. clientes.tuempresa.com)' '')
    if [[ -z $DOMINIO_ADMIN ]]; then
      local base=${DOMINIO_PORTAL#*.}
      [[ $base == *.* ]] || base=$DOMINIO_PORTAL
      DOMINIO_ADMIN=$(preguntar_dominio 'Dirección del panel interno' "admin.$base")
    fi
  fi
  es_dominio "$DOMINIO_PORTAL" || fallar "dominio del portal no válido: $DOMINIO_PORTAL"
  es_dominio "$DOMINIO_ADMIN" || fallar "dominio del panel no válido: $DOMINIO_ADMIN"
  [[ $DOMINIO_PORTAL != "$DOMINIO_ADMIN" ]] || fallar 'el portal y el panel necesitan direcciones distintas.'

  local redes_admin=""
  if [[ $PANEL_ABIERTO == no ]]; then
    redes_admin="$RED_LOCAL 127.0.0.1/8"
  fi

  local pg app
  pg=$(aleatorio_b64url 24)
  app=$(aleatorio_b64url 24)
  local anterior
  anterior=$(umask)
  umask 077
  cat >"$RUTA_ENV" <<EOF
# RuizOS en producción en este servidor. Lo generó deploy/ubuntu/instalar.sh el $(date '+%Y-%m-%d').
# Contiene secretos: guarda una copia fuera del servidor (sudo ruizos copiar-llaves).
# Sin LLAVES_CIFRADO y LLAVE_HMAC no se pueden leer los datos cifrados (CURP, RFC, documentos)
# ni restaurar los respaldos. Para editarlo: sudo ruizos editar-config
NODE_ENV=production
RUIZ_ENV_FILE=$ARCHIVO_ENV

# Base de datos (solo accesible dentro de Docker). Las apps usan el rol de mínimo privilegio ruiz_app.
POSTGRES_USER=ruiz
POSTGRES_DB=ruiz
POSTGRES_PASSWORD=$pg
APP_DB_PASSWORD=$app
DATABASE_URL_MIGRACIONES=postgres://ruiz:$pg@db:5432/ruiz
DATABASE_URL=postgres://ruiz_app:$app@db:5432/ruiz

# Direcciones públicas. Caddy obtiene los certificados HTTPS de Let's Encrypt en cuanto estos
# dominios apunten a la IP pública de la oficina y el router reenvíe los puertos 80 y 443.
ADMIN_URL=https://$DOMINIO_ADMIN
PORTAL_URL=https://$DOMINIO_PORTAL
ADMIN_DOMAIN=$DOMINIO_ADMIN
PORTAL_DOMAIN=$DOMINIO_PORTAL
# Vacío: Caddy escucha en todas las interfaces de este servidor.
CADDY_ESCUCHA=
TRUST_CLOUDFLARE=false
# Redes desde las que se abre el panel interno (separadas por espacio). Vacío: desde cualquier red.
# Para personal fuera de la oficina con VPN (Tailscale), agrega 100.64.0.0/10.
ADMIN_REDES_PERMITIDAS=$redes_admin

# Llaves de esta instalación.
BETTER_AUTH_SECRET=$(aleatorio_b64url 32)
LLAVES_CIFRADO=v1:$(aleatorio_b64 32)
LLAVE_HMAC=$(aleatorio_b64 32)
CRON_SECRET=$(aleatorio_hex 32)
STORAGE_URL_SECRET=$(aleatorio_b64url 32)
BACKUP_EXPORT_PASSPHRASE=$(aleatorio_b64url 24)

# Documentos y respaldos (cifrados en reposo). Respaldo diario verificado y paquete cifrado
# .ruizbackup.enc a las 03:00 de la Ciudad de México (09:00 UTC); se conservan 14 días.
STORAGE_PROVIDER=local
STORAGE_LOCAL_DIR=.storage
BACKUP_DIR=.backups
STORAGE_ENCRYPT_AT_REST=true
STORAGE_HOST_DIR=./.produccion/storage
BACKUP_HOST_DIR=./.produccion/backups
BACKUP_AUTO_ENABLED=true
BACKUP_AUTO_EXPORT=true

# Pagos en línea con Quentli: PENDIENTE de la cuenta productiva de la empresa.
# Mientras tanto los cobros en línea no funcionan (dominio .invalid: no sale ninguna petición).
# Reemplaza las tres líneas con los datos de Quentli. El webhook de Quentli va a:
#   https://$DOMINIO_PORTAL/api/pasarela/quentli/webhook
QUENTLI_API_URL=https://quentli.invalid
QUENTLI_API_KEY=PENDIENTE-cuenta-productiva-de-Quentli
QUENTLI_WEBHOOK_SECRET=$(aleatorio_hex 24)

# Correo: PENDIENTE del servidor SMTP de la empresa. Mientras tanto los correos (invitaciones,
# recuperación de contraseña, alertas) solo quedan en el registro: sudo ruizos registros admin
# Para enviarlos de verdad, borra ALLOW_CONSOLE_EMAIL y completa SMTP_* (o RESEND_API_KEY).
ALLOW_CONSOLE_EMAIL=true
EMAIL_FROM=Ruiz Inmobiliaria <no-responder@$DOMINIO_PORTAL>
# SMTP_HOST=
# SMTP_PORT=587
# SMTP_USER=
# SMTP_PASS=
# SMTP_SECURE=false
# ALERTA_EMAIL=

# Privacidad.
AVISO_PRIVACIDAD_VERSION=JU-FO-001 REV 1
# RETENCION_MESES_INACTIVIDAD queda vacío hasta que lo confirme el área legal.

# MinIO no se usa (perfil minio apagado), pero docker-compose.prod.yml exige estas variables.
MINIO_ROOT_USER=ruiz-$(aleatorio_hex 6)
MINIO_ROOT_PASSWORD=$(aleatorio_b64url 24)
EOF
  umask "$anterior"
  chmod 600 "$RUTA_ENV"
  bien "Se creó $ARCHIVO_ENV con llaves únicas para este servidor."
}

preparar_red_local() {
  if [[ -z $RED_LOCAL ]]; then
    RED_LOCAL=$(detectar_red_local)
    [[ -n $RED_LOCAL ]] || fallar 'no pude detectar la red de la oficina; indícala con --red-local 192.168.1.0/24'
  fi
  es_cidr "$RED_LOCAL" || fallar "red local no válida: $RED_LOCAL (formato 192.168.1.0/24)"
  local partes=${RED_LOCAL%/*} prefijo=${RED_LOCAL#*/}
  RED_LOCAL="$(direccion_de_red "$partes" "$prefijo")/$prefijo"
}

if [[ $SOLO_CONFIGURACION == si ]]; then
  [[ -n $DOMINIO_PORTAL && -n $DOMINIO_ADMIN ]] || fallar '--solo-configuracion necesita --dominio-portal y --dominio-admin.'
  if [[ $PANEL_ABIERTO == no ]]; then
    [[ -n $RED_LOCAL ]] || fallar '--solo-configuracion necesita --red-local (o --panel-abierto).'
    preparar_red_local
  fi
  [[ ! -e $RUTA_ENV ]] || fallar "ya existe $RUTA_ENV; no se sobrescribe."
  generar_configuracion
  exit 0
fi

# --- 0. Revisiones -------------------------------------------------------------------

printf '\nRuizOS: instalación en servidor Ubuntu\nCarpeta: %s\n' "$RAIZ"
[[ $(id -u) -eq 0 ]] || fallar 'ejecuta con sudo: sudo bash deploy/ubuntu/instalar.sh'
[[ -f $RAIZ/docker-compose.prod.yml && -d $RAIZ/.git ]] ||
  fallar "$RAIZ no parece el repositorio de RuizOS (clónalo con git; ver docs/servidor-ubuntu-cockpit.md)."
# shellcheck disable=SC1091
. /etc/os-release
[[ ${ID:-} == ubuntu ]] || fallar "este instalador es para Ubuntu Server (detecté ${PRETTY_NAME:-otro sistema})."
if [[ ${VERSION_ID:-0} != 24.04 ]]; then
  aviso "probado para Ubuntu 24.04 LTS; detecté $VERSION_ID. Se continúa."
fi
[[ $(uname -m) == x86_64 ]] || fallar 'se necesita un procesador de 64 bits (x86_64).'
if snap list docker >/dev/null 2>&1; then
  fallar 'Docker está instalado como snap y no puede usar esta carpeta. Quítalo con "sudo snap remove docker" y vuelve a correr el instalador.'
fi
libre_gb=$(($(df -B1 --output=avail "$RAIZ" | tail -n 1) / 1073741824))
((libre_gb >= 20)) || fallar "hay ${libre_gb} GB libres; se necesitan al menos 20 GB."
memoria_gb=$((($(awk '/MemTotal/ {print $2}' /proc/meminfo) + 524288) / 1048576))
((memoria_gb >= 4)) || fallar "la PC tiene ${memoria_gb} GB de memoria; se necesitan al menos 4 GB."
bien "Ubuntu $VERSION_ID, ${memoria_gb} GB de memoria, ${libre_gb} GB libres."

preparar_red_local
IP_LOCAL=$(ip_local)
bien "Red de la oficina: $RED_LOCAL (este servidor: ${IP_LOCAL:-sin IP})"

# --- 1. Paquetes -----------------------------------------------------------------------

paso 'Paquetes del sistema'
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q --no-install-recommends ca-certificates curl git gnupg nano smartmontools exfatprogs

if docker compose version >/dev/null 2>&1; then
  bien "Docker ya está instalado ($(docker --version))."
else
  bien 'Instalando Docker Engine desde el repositorio oficial de Docker.'
  for p in docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc; do
    if dpkg -s "$p" >/dev/null 2>&1; then apt-get remove -y -q "$p"; fi
  done
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu %s stable\n' \
    "$(dpkg --print-architecture)" "${UBUNTU_CODENAME:-$VERSION_CODENAME}" >/etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker >/dev/null

# Sin cockpit-networkmanager: Ubuntu Server configura la red con netplan y NetworkManager estorbaría.
apt-get install -y -q --no-install-recommends cockpit cockpit-storaged cockpit-packagekit
systemctl enable --now cockpit.socket >/dev/null
bien 'Docker y Cockpit listos.'

# --- 2. Seguridad --------------------------------------------------------------------------

if [[ $ENDURECER == si ]]; then
  paso 'Seguridad del servidor'
  argumentos=(--aplicar --app-dir "$RAIZ" --red-local "$RED_LOCAL" --cockpit)
  usuario=${SUDO_USER:-}
  llaves=""
  [[ -n $usuario ]] && llaves="$(getent passwd "$usuario" | cut -d: -f6)/.ssh/authorized_keys"
  if [[ -n $llaves && -s $llaves ]]; then
    argumentos+=(--usuario-ssh "$usuario")
  else
    argumentos+=(--permitir-clave-ssh)
  fi
  bash "$RAIZ/deploy/endurecer-servidor-linux.sh" "${argumentos[@]}"
else
  aviso 'Se omitió la seguridad del servidor (--sin-endurecer): revisa tú el firewall y SSH.'
fi

# --- 3. Configuración -------------------------------------------------------------------------

paso "Configuración ($ARCHIVO_ENV)"
if [[ -f $RUTA_ENV ]]; then
  chmod 600 "$RUTA_ENV"
  bien "Ya existe $ARCHIVO_ENV; se usa tal cual (para cambiarlo: sudo ruizos editar-config)."
else
  generar_configuracion
fi
install -d -m 755 "$RAIZ/.produccion"
install -d -m 700 -o 1000 -g 1000 "$RAIZ/.produccion/storage" "$RAIZ/.produccion/backups"

# --- 4. Comando ruizos, servicio y USB ---------------------------------------------------------

paso 'Comando ruizos, servicio del sistema y copia automática al USB'
printf 'RUIZOS_DIR=%q\n' "$RAIZ" >/etc/default/ruizos
bash "$RAIZ/deploy/ubuntu/ruizos" _instalar-componentes
bien 'Listo: "sudo ruizos ayuda" muestra los comandos.'

# --- 5. Imágenes, administrador y arranque ------------------------------------------------------

if [[ $RECOMPILAR == si ]] || ! docker image inspect ruizos-app:local ruizos-migrator:local >/dev/null 2>&1; then
  ruizos compilar
fi
ruizos crear-admin

paso 'Arrancando RuizOS'
if systemctl is-active -q ruizos; then
  ruizos _servicio-arrancar
else
  systemctl enable --now ruizos
fi
ruizos esperar

# --- Listo -------------------------------------------------------------------------------------

DOMINIO_PORTAL=$(sed -n 's/^PORTAL_DOMAIN=//p' "$RUTA_ENV" | tail -n 1)
DOMINIO_ADMIN=$(sed -n 's/^ADMIN_DOMAIN=//p' "$RUTA_ENV" | tail -n 1)
paso 'Listo'
cat <<EOF
    Portal de clientes:  https://$DOMINIO_PORTAL
    Panel interno:       https://$DOMINIO_ADMIN
    Cockpit (servidor):  https://${IP_LOCAL:-IP-del-servidor}:9090  (usuario y contraseña de Ubuntu; solo
                         desde la red de la oficina. El aviso de certificado del navegador es normal.)

    Para que los clientes entren desde internet (una sola vez):
      1. Router: reserva la IP ${IP_LOCAL:-del servidor} para este equipo y reenvía los puertos
         80 y 443 (TCP, y 443 UDP) hacia ella.
      2. DNS del dominio: registros A de $DOMINIO_PORTAL y $DOMINIO_ADMIN hacia la IP
         pública de la oficina (sin registros AAAA).
      Al terminar los dos pasos corre "sudo ruizos reiniciar": Caddy pide los certificados HTTPS
      en ese momento (si no, espera a su siguiente reintento, que puede tardar horas). Revisa con:
         sudo ruizos estado

    Hazlo hoy:
      - Guarda las llaves fuera del servidor: USB con etiqueta RUIZLLAVES y sudo ruizos copiar-llaves
      - Respaldos: conecta un USB con etiqueta RUIZRESP (exFAT) y se copian solos.

    Pendiente para operar con clientes reales (sudo ruizos editar-config):
      - Pagos en línea: credenciales productivas de Quentli.
      - Correo: servidor SMTP de la empresa.
EOF
