'use client'
import { Alerta, Boton, Campo, Entrada } from '@ruiz/ui'
import Link from 'next/link'
import { type FormEvent, useState } from 'react'
import { authCliente, mensajeDeError, useHidratado } from '@/lib/auth-cliente'

export interface CredencialesDemo {
  email: string
  password: string
}

/**
 * Formulario de acceso al Portal de Clientes.
 * Las credenciales demo (`demo`) se pasan desde el Server Component únicamente en entornos no productivos.
 */
export function FormularioLogin({ demo }: { demo?: CredencialesDemo }) {
  const listo = useHidratado()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mostrarPassword, setMostrarPassword] = useState(false)
  const [pasoTotp, setPasoTotp] = useState(false)
  const [codigo2fa, setCodigo2fa] = useState('')
  const [usarRespaldo, setUsarRespaldo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setEnviando(true)
    const datos = new FormData(e.currentTarget)
    const { data, error: err } = await authCliente.signIn.email({
      email: String(datos.get('email') ?? '').trim(),
      password: String(datos.get('password') ?? ''),
    })
    if (err) {
      setEnviando(false)
      setError(mensajeDeError(err, 'Correo o contraseña incorrectos.'))
      return
    }
    if ((data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
      setEnviando(false)
      setPasoTotp(true)
      return
    }
    // Recarga completa para hidratar el encabezado autenticado y redirigir desde servidor si aplica consentimiento.
    window.location.assign('/mis-lotes')
  }

  async function verificarSegundoFactor(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setEnviando(true)
    const code = codigo2fa.trim()
    const res = usarRespaldo
      ? await authCliente.twoFactor.verifyBackupCode({ code })
      : await authCliente.twoFactor.verifyTotp({ code })
    if (res.error) {
      setEnviando(false)
      setError(mensajeDeError(res.error, 'Código incorrecto o expirado. Intenta nuevamente.'))
      return
    }
    window.location.assign('/mis-lotes')
  }

  function llenarDemo() {
    if (!demo) return
    setError(null)
    setEmail(demo.email)
    setPassword(demo.password)
  }

  if (pasoTotp) {
    return (
      <form method="post" onSubmit={verificarSegundoFactor} className="grid gap-4">
        {error ? <Alerta>{error}</Alerta> : null}
        <p className="text-sm text-tenue">
          Tu cuenta tiene verificación en dos pasos activa. Captura el código de tu aplicación autenticadora para continuar.
        </p>
        <Campo etiqueta={usarRespaldo ? 'Código de respaldo' : 'Código de 6 dígitos (TOTP)'} htmlFor="portal_2fa_code">
          <Entrada
            id="portal_2fa_code"
            name="codigo"
            inputMode={usarRespaldo ? 'text' : 'numeric'}
            maxLength={usarRespaldo ? 24 : 6}
            autoComplete="one-time-code"
            required
            value={codigo2fa}
            onChange={(e) => setCodigo2fa(e.target.value)}
          />
        </Campo>
        <Boton type="submit" disabled={!listo || enviando} cargando={enviando}>
          {enviando ? 'Verificando…' : 'Verificar acceso'}
        </Boton>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setUsarRespaldo((v) => !v)
              setCodigo2fa('')
              setError(null)
            }}
            className="text-editorial underline-offset-4 hover:underline"
          >
            {usarRespaldo ? 'Usar código de aplicación (6 dígitos)' : 'Usar código de respaldo'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPasoTotp(false)
              setCodigo2fa('')
              setError(null)
            }}
            className="text-tenue underline-offset-4 hover:underline"
          >
            Volver al inicio
          </button>
        </div>
      </form>
    )
  }

  return (
    <div className="grid gap-5">
      <form method="post" onSubmit={enviar} className="grid gap-4">
        {error ? <Alerta>{error}</Alerta> : null}
        <Campo etiqueta="Correo" htmlFor="email">
          <Entrada
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            required
            placeholder="tu-correo@ejemplo.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Campo>
        <Campo etiqueta="Contraseña" htmlFor="password">
          <div className="relative flex items-center">
            <Entrada
              id="password"
              name="password"
              type={mostrarPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              placeholder="Tu contraseña de acceso"
              className="pr-24"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setMostrarPassword((v) => !v)}
              aria-pressed={mostrarPassword}
              className="absolute right-2 rounded-pastilla px-2.5 py-1 text-xs font-semibold text-oscuro hover:bg-superficie-tenue"
            >
              {mostrarPassword ? 'Ocultar' : 'Mostrar'}
            </button>
          </div>
        </Campo>
        <div className="flex items-center justify-end">
          <Link href="/recuperar-password" className="text-xs font-medium text-editorial underline-offset-4 hover:underline">
            ¿Olvidaste tu contraseña?
          </Link>
        </div>
        <Boton type="submit" disabled={!listo || enviando} cargando={enviando}>
          {enviando ? 'Entrando…' : 'Entrar'}
        </Boton>
      </form>

      {demo ? (
        <div className="rounded-control border border-dashed border-borde-fuerte bg-superficie-tenue p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-botanico">Cuenta de demostración</p>
              <p className="mt-1 text-xs text-tenue">
                Usuario: <code className="font-mono text-texto">{demo.email}</code> · Clave:{' '}
                <code className="font-mono text-texto">{demo.password}</code>
              </p>
            </div>
            <Boton type="button" variante="secundario" tamano="chico" disabled={!listo || enviando} onClick={llenarDemo}>
              Autocompletar cuenta demo
            </Boton>
          </div>
        </div>
      ) : null}
    </div>
  )
}
