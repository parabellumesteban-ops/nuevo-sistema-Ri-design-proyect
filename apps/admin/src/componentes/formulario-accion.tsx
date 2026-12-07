'use client'
import { Alerta, Boton, type PropsBoton } from '@ruiz/ui'
import { type FormEvent, type ReactNode, useEffect, useRef, useState, useTransition } from 'react'

export interface EstadoForm {
  ok?: boolean
  mensaje?: string
  erroresCampo?: Record<string, string>
}

function esErrorNavegacionNext(err: unknown): boolean {
  if (typeof err !== 'object' || err === null || !('digest' in err)) return false
  const digest = (err as { digest?: unknown }).digest
  return typeof digest === 'string' && (digest.startsWith('NEXT_REDIRECT') || digest.startsWith('NEXT_HTTP_ERROR_FALLBACK'))
}

function etiquetaCampoLegible(campo: string): string {
  if (campo === '_general') return 'Formulario'
  return campo
    .replaceAll('.', ' · ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
}

/**
 * Formulario que llama a una Server Action y muestra su resultado. A diferencia de
 * `<form action>`, no borra lo capturado cuando la acción responde con un error.
 * `extra` permite dibujar datos adicionales del resultado (p. ej. un reporte).
 * Con `idempotente: true`, adjunta una `llaveIdempotencia` estable entre reintentos
 * fallidos y la regenera automáticamente tras un envío exitoso.
 * M-37: muestra errores de validación por campo sin alterar el rol de alerta principal.
 * M-39: atrapa rechazos de red mostrando una alerta amigable sin tragarse `NEXT_REDIRECT`.
 */
export function FormularioAccion<E extends EstadoForm>({
  accion,
  children,
  textoBoton,
  textoEnviando = 'Guardando…',
  variante,
  className,
  limpiarAlTerminar = false,
  idempotente = false,
  extra,
}: {
  accion: (form: FormData) => Promise<E>
  children?: ReactNode
  textoBoton: string
  textoEnviando?: string
  variante?: PropsBoton['variante']
  className?: string
  limpiarAlTerminar?: boolean
  idempotente?: boolean
  extra?: (estado: E) => ReactNode
}) {
  const [estado, setEstado] = useState<E | null>(null)
  const [pendiente, iniciar] = useTransition()
  const llaveRef = useRef<string | null>(null)
  const formRef = useRef<HTMLFormElement | null>(null)

  useEffect(() => {
    const form = formRef.current
    if (!form) return
    const invalidos = new Set(Object.keys(estado?.erroresCampo ?? {}))
    for (const el of Array.from(form.elements)) {
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) continue
      const nombre = el.name
      if (!nombre) continue
      const nombrePunto = nombre.replaceAll('_', '.')
      if (invalidos.has(nombre) || invalidos.has(nombrePunto)) {
        el.setAttribute('aria-invalid', 'true')
      } else {
        el.removeAttribute('aria-invalid')
      }
    }
  }, [estado])

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const formulario = e.currentTarget
    const datos = new FormData(formulario)
    if (idempotente) {
      llaveRef.current ??= crypto.randomUUID()
      datos.set('llaveIdempotencia', llaveRef.current)
    }
    iniciar(async () => {
      try {
        const r = await accion(datos)
        setEstado(r)
        if (r.ok) {
          if (idempotente) llaveRef.current = null
          if (limpiarAlTerminar) formulario.reset()
        }
      } catch (err) {
        if (esErrorNavegacionNext(err)) throw err
        setEstado({
          ok: false,
          mensaje: 'No se pudo conectar con el servidor. Verifica tu conexión e intenta de nuevo.',
        } as E)
      }
    })
  }

  const listaErrores = Object.entries(estado?.erroresCampo ?? {})

  return (
    <form ref={formRef} method="post" onSubmit={enviar} className={className ?? 'grid gap-4'}>
      {estado?.mensaje ? (
        <Alerta tono={estado.ok ? 'exito' : 'error'} className="col-span-full">
          {estado.mensaje}
        </Alerta>
      ) : null}
      {listaErrores.length > 0 ? (
        <ul
          data-testid="errores-campo"
          aria-live="polite"
          className="col-span-full grid gap-1 rounded-control border border-peligro/35 bg-peligro/5 px-3.5 py-2.5 text-xs text-peligro"
        >
          {listaErrores.map(([campo, detalle]) => (
            <li key={campo}>
              <strong className="capitalize">{etiquetaCampoLegible(campo)}:</strong> {detalle}
            </li>
          ))}
        </ul>
      ) : null}
      {children}
      <div className="col-span-full">
        <Boton type="submit" variante={variante} disabled={pendiente} cargando={pendiente}>
          {pendiente ? textoEnviando : textoBoton}
        </Boton>
      </div>
      {estado && extra ? <div className="col-span-full">{extra(estado)}</div> : null}
    </form>
  )
}
