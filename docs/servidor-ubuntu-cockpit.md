# Servidor dedicado con Ubuntu Server y Cockpit

Guía para dejar RuizOS en una PC de la oficina encendida todo el día: aloja el **portal de clientes** y el **panel interno**, con HTTPS, respaldos diarios y un panel web (Cockpit) para vigilar la PC sin saber Linux. La página institucional (ruizinmobiliaria.com) se queda donde está.

El instalador `deploy/ubuntu/instalar.sh` hace en un solo paso los Días 0 y 1 de la [guía de despliegue](./guia-despliegue-autonomo-y-escalabilidad.md). Después, todo se opera con el comando `ruizos`.

## Qué necesitas

| Qué | Para qué |
|---|---|
| La PC: procesador de 64 bits con 2 núcleos o más, 8 GB de memoria (mínimo 4), SSD con 40 GB libres o más | Correr el sistema. Una AMD A6-7400K con 16 GB y SSD de 500 GB alcanza para Ruiz Inmobiliaria; el procesador es lo más justo y se nota sobre todo al compilar. |
| Internet en la oficina con **IP pública**, de preferencia fija | Que los clientes y Quentli lleguen al servidor. Ver [¿Tengo IP pública?](#tengo-ip-pública) |
| Acceso al router | Reservar la IP del servidor y reenviar los puertos 80 y 443. |
| Acceso al DNS del dominio | Crear las direcciones del portal y del panel (por ejemplo `clientes.ruizinmobiliaria.com` y `admin.ruizinmobiliaria.com`). |
| Tres memorias USB | Una de 8 GB para instalar Ubuntu; otra para **respaldos** (etiqueta `RUIZRESP`); otra para **llaves** (etiqueta `RUIZLLAVES`). |
| No-break (UPS) | Recomendado: un apagón no tumba el portal ni corrompe nada. |

Las dos USB de respaldos y llaves se preparan desde Windows: clic derecho → Formatear → sistema de archivos **exFAT** y la etiqueta de volumen `RUIZRESP` o `RUIZLLAVES`.

## 1. Preparar la PC (una vez)

1. Limpia los ventiladores; en un equipo de más de 10 años conviene cambiar la pasta térmica.
2. En el BIOS:
   - **Restore on AC Power Loss** (o "After Power Failure") en **Power On**: la PC se prende sola al volver la luz.
   - Arranque desde USB habilitado.
3. Si el menú de la USB de Ubuntu ofrece **Test memory** (memtest86+), córrelo una vez: una memoria dañada causa errores difíciles de rastrear.

## 2. Instalar Ubuntu Server 24.04 LTS

1. En tu PC con Windows, descarga **Ubuntu Server 24.04 LTS** de ubuntu.com y grábalo en la USB con Rufus o balenaEtcher.
2. Arranca la PC desde la USB y sigue el instalador:
   - **Idioma y teclado:** Español; teclado Latinoamericano.
   - **Tipo:** Ubuntu Server (no la versión "minimized").
   - **Red:** déjala en automático (DHCP). La IP se reserva después en el router.
   - **Almacenamiento:** "Use an entire disk" con LVM. En el resumen, edita `ubuntu-lv` y ponle el **tamaño máximo**: el instalador solo usa una parte del disco por omisión.
   - **Cifrado del disco** ("Encrypt the LVM group with LUKS"): ver la decisión de abajo.
   - **Perfil:** tu nombre, nombre del servidor (por ejemplo `ruizos`), usuario y una contraseña fuerte. Esta contraseña también es la de Cockpit.
   - **SSH:** marca **Install OpenSSH server**.
   - **Featured snaps:** **no marques ninguno**, en especial `docker`; el instalador de RuizOS pone la versión correcta.
3. Al terminar, retira la USB, reinicia y entra con tu usuario.

> **¿Cifrar el disco?** Con cifrado, si se roban la PC no se puede leer nada, pero **en cada arranque alguien tiene que escribir la contraseña** frente a la PC (por ejemplo, después de un apagón). Sin cifrado arranca sola, pero quien se lleve la PC podría leer las llaves y, con ellas, los datos de los clientes. Recomendado: **cifrar y tener no-break**, para que los reinicios sean raros. Si la PC queda en un lugar cerrado con llave y nadie podría escribir la contraseña tras un apagón, sin cifrado es aceptable.

Si después necesitas el espacio completo del disco y no lo ajustaste al instalar:

```bash
sudo lvextend -r -l +100%FREE /dev/ubuntu-vg/ubuntu-lv
```

## 3. Descargar RuizOS

```bash
sudo mkdir -p /opt/ruizos
sudo chown "$USER": /opt/ruizos
git clone https://github.com/Pandepoder/RuizOS.git /opt/ruizos
```

Se descarga lo que esté en la rama `main` de GitHub. Si el repositorio es privado, GitHub pide usuario y contraseña: en la contraseña pega un **token de solo lectura** (GitHub → Settings → Developer settings → Fine-grained tokens, con acceso solo a ese repositorio y permiso *Contents: Read-only*). Para no escribirlo en cada actualización:

```bash
git -C /opt/ruizos config credential.helper store
```

Sin internet hacia GitHub también sirve copiar la carpeta completa del proyecto, **incluida la carpeta oculta `.git`**, en una USB a `/opt/ruizos`.

## 4. Instalar

```bash
cd /opt/ruizos
sudo bash deploy/ubuntu/instalar.sh
```

El instalador:

1. Instala Docker, Cockpit y las herramientas del sistema.
2. Aplica la seguridad: firewall con 80 y 443 abiertos a internet, y SSH y Cockpit **solo desde la red de la oficina**; fail2ban, reloj sincronizado y parches de seguridad automáticos.
3. Pregunta las direcciones del portal y del panel, y genera `.env.produccion` con llaves únicas.
4. Compila el sistema. **Con 2 núcleos tarda bastante**; no cierres la ventana.
5. Pide los datos del primer administrador (la contraseña se escribe oculta y no se guarda).
6. Deja RuizOS como servicio: arranca solo cada vez que se prende la PC.

Por omisión, **el panel interno solo abre desde la red de la oficina**; el portal de clientes abre desde cualquier lugar. Para personal que trabaje fuera, ver [Panel interno desde fuera de la oficina](#panel-interno-desde-fuera-de-la-oficina).

Si algo falla, se puede volver a correr: respeta lo que ya está hecho y nunca sobrescribe `.env.produccion`.

## 5. Router y dominio (una vez)

1. **Router:**
   - Reserva la IP del servidor (la muestra el instalador; "reserva DHCP" o "IP estática por MAC").
   - Reenvía los puertos **80 TCP**, **443 TCP** y **443 UDP** hacia esa IP ("Port forwarding" o "Servidores virtuales").
2. **DNS del dominio**, donde se administra ruizinmobiliaria.com:
   - Un registro **A** para la dirección del portal y otro para la del panel, los dos con la **IP pública de la oficina**.
   - **No** agregues registros AAAA (IPv6).
3. En el servidor:

   ```bash
   sudo ruizos reiniciar
   sudo ruizos estado
   ```

   En "Certificados HTTPS" deben aparecer las dos direcciones con *certificate obtained successfully*. Puede tardar unos minutos en lo que el DNS se propaga.
4. Prueba desde un **celular con datos móviles** (no con el wifi de la oficina): el portal debe abrir con candado. El panel interno debe responder **403**, porque estás fuera de la oficina.

### ¿Tengo IP pública?

Compara la IP "WAN" o "de internet" que muestra el router con la que da cualquier página de "cuál es mi IP" desde un navegador de la oficina:

- **Son iguales:** tienes IP pública. Si cambia de vez en cuando, pide a tu proveedor una **IP fija**; si no, habría que actualizar el DNS cada vez que cambie.
- **Son distintas, o la del router empieza con 100.64 a 100.127:** estás detrás de CGNAT y desde fuera no se puede llegar al servidor. Pide a tu proveedor una IP pública (suele venir con los planes de negocio). Otra opción es un VPS pequeño que reenvíe el tráfico por un túnel cifrado, sin descifrarlo; habría que configurarlo aparte.

### Desde la oficina no abre el panel o el portal

Muchos routers no permiten entrar a la IP pública desde la propia red (lo que se llama *NAT loopback*). Si en la oficina no abren las direcciones pero desde el celular con datos sí, haz que las PCs de la oficina resuelvan esas direcciones a la IP local del servidor:

- **En el router**, si tiene "DNS local" o "host estático": las dos direcciones hacia la IP del servidor. Es lo mejor, porque sirve para todas las PCs.
- **O en cada PC con Windows:** como administrador, agrega al final de `C:\Windows\System32\drivers\etc\hosts` una línea con la IP del servidor y las dos direcciones. Por ejemplo, `192.168.1.20 clientes.ruizinmobiliaria.com admin.ruizinmobiliaria.com`.

## 6. Primer acceso y pendientes

1. Abre el panel interno desde la oficina. La primera vez pide activar la **verificación en dos pasos** (escanea el QR con Google o Microsoft Authenticator y guarda los códigos de respaldo) y cambiar la contraseña.
2. En **Configuración → Identidad y contacto** captura los datos de la oficina; después **Desarrollos** y **Lotes**.
3. Guarda las llaves (ver [Respaldos](#7-respaldos)).
4. Cuando tengas los datos, completa en `sudo ruizos editar-config`:
   - **Quentli** (pagos en línea): `QUENTLI_API_URL`, `QUENTLI_API_KEY` y `QUENTLI_WEBHOOK_SECRET`. En Quentli, el webhook va a `https://<dirección del portal>/api/pasarela/quentli/webhook`.
   - **Correo**: borra `ALLOW_CONSOLE_EMAIL=true` y completa `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` y `EMAIL_FROM`. Opcional: `ALERTA_EMAIL`, para recibir avisos del sistema.

   Al salir del editor (Ctrl+O y Enter para guardar, Ctrl+X para salir), `ruizos` ofrece aplicar los cambios. Después corre `sudo ruizos verificar --estricto`: no debe quedar ningún **FALLO**.

## 7. Respaldos

- **Automáticos:** cada madrugada (03:00, hora del centro de México) el sistema hace un respaldo verificado de la base y los documentos, y un **paquete cifrado** `.ruizbackup.enc`. Se conservan 14 días en el propio servidor.
- **Copia fuera del servidor:** conecta la USB `RUIZRESP` y espera un par de minutos. Se copian solos los paquetes que falten, sin borrar los anteriores. La USB queda con un archivo `ULTIMA-COPIA-RUIZOS.txt` que dice qué se copió; también se ve en Cockpit → Registros. Recomendado: una vez por semana, y guardar la USB **fuera de la oficina**. Con dos USB que se alternan es todavía mejor.
- **Llaves:** conecta la USB `RUIZLLAVES` y corre `sudo ruizos copiar-llaves`. Hazlo al instalar y cada vez que edites la configuración. **Guárdala aparte de la de respaldos**: sin las llaves los respaldos no sirven, y con ellas cualquiera podría leerlos. Es la custodia "Doble Sobre" de la guía de despliegue.
- **Respaldo en este momento:** `sudo ruizos respaldar`. Además, `ruizos actualizar` siempre respalda antes de actualizar.

### Restaurar

En el mismo servidor, para volver a un respaldo:

```bash
sudo ruizos restaurar
```

Toma el paquete más reciente de la USB `RUIZRESP`, si está conectada, o el más reciente del servidor. También acepta una ruta: `sudo ruizos restaurar /ruta/respaldo-....ruizbackup.enc`. Pide escribir `RESTAURAR`, guarda antes una copia del estado actual y restaura en una base temporal: si algo falla, los datos que había no se pierden.

**En un servidor nuevo** (la PC se descompuso o se cambió):

1. Instala Ubuntu y descarga RuizOS (pasos 2 y 3).
2. **Antes de instalar**, copia el archivo de llaves de la USB `RUIZLLAVES` como `/opt/ruizos/.env.produccion`: el instalador lo respeta y usa esas llaves en vez de generar otras.
3. Corre el instalador (paso 4) y después `sudo ruizos restaurar` con la USB `RUIZRESP` conectada. El administrador que pida el instalador se reemplaza por las cuentas del respaldo.

## 8. Cockpit: vigilar el servidor desde tu PC

Abre `https://<IP del servidor>:9090` desde una PC de la oficina y entra con el usuario y la contraseña de Ubuntu. El navegador avisa que el certificado no es de confianza; es normal en Cockpit dentro de la red local, acepta y continúa.

| Sección | Para qué |
|---|---|
| Resumen | Uso del procesador y la memoria, y reiniciar o apagar la PC. |
| Almacenamiento | Espacio del disco y salud del SSD. |
| Actualizaciones de software | Los parches de seguridad se instalan solos de madrugada. Si aparece "Se requiere reiniciar", hazlo en un horario tranquilo: RuizOS vuelve a arrancar solo. |
| Servicios → `ruizos` | Ver si RuizOS está activo; iniciar, detener o reiniciar. |
| Registros | Qué ha pasado, incluidas las copias a la USB. |
| Terminal | Para los comandos `sudo ruizos ...`. |

## 9. Comando `ruizos`

| Comando | Qué hace |
|---|---|
| `sudo ruizos estado` | Servicios, salud, certificados HTTPS, último respaldo y disco. |
| `sudo ruizos registros [admin\|portal\|cron\|caddy\|db]` | Registro en vivo; Ctrl+C para salir. |
| `sudo ruizos iniciar` / `detener` / `reiniciar` | Arranca, apaga (los datos se conservan) o reinicia. |
| `sudo ruizos respaldar` | Respaldo verificado y su paquete cifrado, en este momento. |
| `sudo ruizos copiar-usb` | Copia a la USB `RUIZRESP` (al conectarla se hace solo). |
| `sudo ruizos copiar-respaldos-a <carpeta>` | Igual, a otro disco o carpeta de red ya montada. |
| `sudo ruizos copiar-llaves` | Copia las llaves a la USB `RUIZLLAVES`. |
| `sudo ruizos restaurar [paquete]` | Vuelve a un respaldo. |
| `sudo ruizos editar-config` | Quentli, correo y redes del panel; aplica los cambios. |
| `sudo ruizos actualizar` | Respalda, descarga la versión nueva de GitHub, compila y aplica. |
| `sudo ruizos verificar [--estricto]` | Revisión de producción sin mostrar secretos. |

## Panel interno desde fuera de la oficina

El panel solo abre desde las redes de `ADMIN_REDES_PERMITIDAS` (en `sudo ruizos editar-config`). Para quien trabaje fuera, lo recomendado es una VPN como **Tailscale**: se instala en el servidor y en la laptop de esa persona, y se agrega `100.64.0.0/10` a esa línea, separada por un espacio. Para abrirlo a cualquier red, deja la línea vacía; la verificación en dos pasos sigue siendo obligatoria, pero el panel queda expuesto a internet.

## Notas técnicas

- Todo vive en `/opt/ruizos`: `.env.produccion` (permisos 600, solo root), documentos y respaldos en `.produccion/` y la base de datos en el volumen de Docker del proyecto `ruizos`.
- Docker publica solo los puertos 80 y 443 de Caddy; las aplicaciones escuchan en `127.0.0.1` y la base de datos solo en la red interna de Docker. SSH (22) y Cockpit (9090) se abren en el firewall solo para la red de la oficina.
- Si tu usuario de Ubuntu no tenía una llave SSH al instalar, SSH acepta contraseña, pero solo desde la oficina. Para endurecerlo, agrega tu llave y corre `sudo bash deploy/endurecer-servidor-linux.sh --aplicar --app-dir /opt/ruizos --red-local <red> --cockpit`.
- La IP real del visitante llega a Caddy por IPv4. Por eso no se publican registros AAAA: por IPv6, Docker reenviaría las conexiones con su propia IP interna, y el panel las rechazaría.
