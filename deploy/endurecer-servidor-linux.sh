#!/usr/bin/env bash
# =============================================================================
# Endurecimiento base de servidor Linux (Ubuntu 24.04 LTS / Debian 12) para ruiz-v2
# =============================================================================
# Implementa la Fase 3 y 4 del plan de producción con autonomía total (sin terceros):
#   1. Verifica que exista una llave SSH autorizada antes de desactivar contraseñas.
#   2. Endurece sshd (solo llaves Ed25519/RSA, sin root directo ni PasswordAuthentication).
#   3. Configura firewall UFW (denegar todo entrante; abrir solo SSH, 80/tcp, 443/tcp y 443/udp).
#   4. Instala y habilita fail2ban, chrony (reloj UTC para 2FA TOTP y webhooks Quentli)
#      y unattended-upgrades para parches de seguridad automáticos.
#   5. Aplica permisos estrictos a .env (600) y .storage / .backups (UID 1000, modo 700).
#
# Uso:
#   sudo bash deploy/endurecer-servidor-linux.sh --dry-run   # Solo muestra acciones (por defecto)
#   sudo bash deploy/endurecer-servidor-linux.sh --aplicar --app-dir /opt/ruiz-v2 [--ssh-port 22] [--usuario-ssh deploy]
#
# Servidor en la red de una oficina (lo usa deploy/ubuntu/instalar.sh):
#   --red-local <CIDR>      SSH solo desde esa red (p. ej. 192.168.1.0/24) en vez de desde cualquier lugar.
#   --cockpit               abre Cockpit (9090/tcp) solo desde la red local. Requiere --red-local.
#   --permitir-clave-ssh    conserva el acceso SSH con contraseña (sin llave). Requiere --red-local:
#                           así SSH no es alcanzable desde internet.
# =============================================================================

set -euo pipefail

MODO="dry-run"
APP_DIR="/opt/ruiz-v2"
SSH_PORT="22"
USUARIO_SSH="${SUDO_USER:-}"
RED_LOCAL=""
COCKPIT="no"
PERMITIR_CLAVE_SSH="no"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) MODO="dry-run"; shift ;;
    --aplicar) MODO="aplicar"; shift ;;
    --app-dir) APP_DIR="${2:?Falta ruta tras --app-dir}"; shift 2 ;;
    --ssh-port) SSH_PORT="${2:?Falta puerto tras --ssh-port}"; shift 2 ;;
    --usuario-ssh) USUARIO_SSH="${2:?Falta usuario tras --usuario-ssh}"; shift 2 ;;
    --red-local) RED_LOCAL="${2:?Falta CIDR tras --red-local}"; shift 2 ;;
    --cockpit) COCKPIT="si"; shift ;;
    --permitir-clave-ssh) PERMITIR_CLAVE_SSH="si"; shift ;;
    -h|--help|--ayuda)
      sed -n '2,22p' "$0"
      exit 0
      ;;
    *)
      echo "Opción desconocida: $1" >&2
      exit 1
      ;;
  esac
done

if [[ -n "$RED_LOCAL" && ! "$RED_LOCAL" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$ ]]; then
  echo "ERROR: --red-local espera una red IPv4 en formato CIDR (p. ej. 192.168.1.0/24)." >&2
  exit 1
fi
if [[ -z "$RED_LOCAL" && ( "$COCKPIT" == "si" || "$PERMITIR_CLAVE_SSH" == "si" ) ]]; then
  echo "ERROR: --cockpit y --permitir-clave-ssh requieren --red-local." >&2
  exit 1
fi
CLAVE_SSH_EFECTIVA="no"
[[ "$PERMITIR_CLAVE_SSH" == "si" ]] && CLAVE_SSH_EFECTIVA="yes"

ejecutar() {
  if [[ "$MODO" == "dry-run" ]]; then
    echo "[dry-run] $*"
  else
    echo "[aplicar] $*"
    "$@"
  fi
}

echo "=== Endurecimiento de servidor Linux ruiz-v2 (modo: $MODO) ==="
echo "Directorio app: $APP_DIR | Puerto SSH: $SSH_PORT | Usuario SSH: ${USUARIO_SSH:-<no especificado>}"
echo "Red local: ${RED_LOCAL:-<ninguna: SSH abierto a cualquier red>} | Cockpit: $COCKPIT | SSH con contraseña: $PERMITIR_CLAVE_SSH"

if [[ "$MODO" == "aplicar" && "$(id -u)" -ne 0 ]]; then
  echo "ERROR: Ejecuta con sudo/root al usar --aplicar." >&2
  exit 1
fi

# 1. Verificación preventiva anti-bloqueo SSH
if [[ "$PERMITIR_CLAVE_SSH" == "si" ]]; then
  echo "AVISO: SSH conserva el acceso con contraseña, solo desde $RED_LOCAL. Recomendado: agrega una llave y vuelve a correr sin --permitir-clave-ssh."
elif [[ -n "$USUARIO_SSH" ]]; then
  HOME_USUARIO="$(getent passwd "$USUARIO_SSH" | cut -d: -f6 || true)"
  AUTH_KEYS="${HOME_USUARIO}/.ssh/authorized_keys"
  if [[ "$MODO" == "aplicar" && ( ! -s "$AUTH_KEYS" ) ]]; then
    echo "ERROR: No se encontró $AUTH_KEYS con llaves públicas para '$USUARIO_SSH'." >&2
    echo "Agrega tu llave Ed25519 antes de desactivar PasswordAuthentication para evitar quedar fuera." >&2
    exit 1
  fi
  echo "OK: Llave SSH verificada para $USUARIO_SSH ($AUTH_KEYS)."
else
  echo "AVISO: Especifica --usuario-ssh <usuario> para verificar authorized_keys antes de aplicar."
fi

# 2. Paquetes de seguridad y sincronización de reloj UTC (crítico para TOTP 2FA y Quentli)
ejecutar apt-get update -y
ejecutar apt-get install -y --no-install-recommends ufw fail2ban chrony unattended-upgrades

# 3. Firewall perimetral UFW (se abre el puerto SSH ANTES de recargar sshd para no dejar fuera al operador — M-48)
ejecutar ufw default deny incoming
ejecutar ufw default allow outgoing
if [[ -n "$RED_LOCAL" ]]; then
  # Quita la regla abierta a cualquier red de una ejecución anterior (no falla si no existe).
  ejecutar ufw delete allow "${SSH_PORT}/tcp" || true
  ejecutar ufw allow from "$RED_LOCAL" to any port "$SSH_PORT" proto tcp comment "SSH solo red local"
  if [[ "$COCKPIT" == "si" ]]; then
    ejecutar ufw allow from "$RED_LOCAL" to any port 9090 proto tcp comment "Cockpit solo red local"
  fi
else
  ejecutar ufw allow "${SSH_PORT}/tcp" comment "SSH administrativo"
fi
ejecutar ufw allow 80/tcp comment "HTTP ACME / redireccion Caddy"
ejecutar ufw allow 443/tcp comment "HTTPS Caddy"
ejecutar ufw allow 443/udp comment "HTTP/3 QUIC Caddy"
if [[ "$MODO" == "dry-run" ]]; then
  echo "[dry-run] ufw --force enable && ufw status verbose"
else
  ufw --force enable
  ufw status verbose
fi

# 4. Endurecimiento drop-in de SSHD con prioridad 01-* para ganar a 50-cloud-init.conf (first-match-wins — M-48)
SSHD_DROPIN="/etc/ssh/sshd_config.d/01-ruiz-hardening.conf"
SSHD_DROPIN_LEGADO="/etc/ssh/sshd_config.d/99-ruiz-hardening.conf"
# Por omisión solo llaves. Con --permitir-clave-ssh (exige --red-local) se conserva la contraseña:
# el firewall ya limita SSH a la red de la oficina.
LINEA_CLAVE_SSH="PasswordAuthentication no"
PATRON_CLAVE_SSH='^passwordauthentication no$'
if [[ "$CLAVE_SSH_EFECTIVA" == "yes" ]]; then
  LINEA_CLAVE_SSH="PasswordAuthentication yes"
  PATRON_CLAVE_SSH='^passwordauthentication yes$'
fi
if [[ "$MODO" == "dry-run" ]]; then
  echo "[dry-run] Escribir $SSHD_DROPIN (PermitRootLogin no, $LINEA_CLAVE_SSH, KbdInteractiveAuthentication no, Port $SSH_PORT) y validar con sshd -T"
else
  rm -f "$SSHD_DROPIN_LEGADO"
  cat > "$SSHD_DROPIN" <<EOF
# Endurecimiento automático ruiz-v2 (Fase 3 / M-48)
Port ${SSH_PORT}
PermitRootLogin no
${LINEA_CLAVE_SSH}
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 4
X11Forwarding no
AllowAgentForwarding no
EOF
  sshd -t
  SSHD_EFECTIVO="$(sshd -T)"
  if ! printf '%s\n' "$SSHD_EFECTIVO" | grep -Eq "$PATRON_CLAVE_SSH"; then
    echo "ERROR (M-48): Otra regla SSH está sobreescribiendo PasswordAuthentication; revisa /etc/ssh/sshd_config y /etc/ssh/sshd_config.d/." >&2
    exit 1
  fi
  if ! printf '%s\n' "$SSHD_EFECTIVO" | grep -Eq '^permitrootlogin no$'; then
    echo "ERROR (M-48): Otra regla SSH está sobreescribiendo PermitRootLogin; revisa /etc/ssh/sshd_config y /etc/ssh/sshd_config.d/." >&2
    exit 1
  fi
  systemctl reload ssh || systemctl reload sshd
fi

# 5. Servicios de protección y reloj UTC
ejecutar systemctl enable --now chrony
ejecutar systemctl enable --now fail2ban
ejecutar systemctl enable --now unattended-upgrades

# 6. Permisos estrictos de secretos y directorios persistentes del contenedor (UID 1000 = node)
if [[ -d "$APP_DIR" ]]; then
  if [[ -f "$APP_DIR/.env" ]]; then
    ejecutar chmod 600 "$APP_DIR/.env"
  else
    echo "AVISO: No existe aún $APP_DIR/.env (recuerda aplicar chmod 600 al crearlo)."
  fi
  ejecutar mkdir -p "$APP_DIR/.storage" "$APP_DIR/.backups"
  ejecutar chown -R 1000:1000 "$APP_DIR/.storage" "$APP_DIR/.backups"
  ejecutar chmod 700 "$APP_DIR/.storage" "$APP_DIR/.backups"
else
  echo "AVISO: No existe $APP_DIR todavía; omite ajuste de permisos hasta clonar/desplegar."
fi

echo "=== Fin de endurecimiento ($MODO) ==="
