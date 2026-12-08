'use client'
import { Alerta, IconoFlecha } from '@ruiz/ui'
import Link from 'next/link'
import { type FormEvent, useState, useTransition } from 'react'
import { enviarSoporteAccion } from '@/acciones/portal'
import type { EstadoForm } from '@/componentes/formulario-accion'

export function FormularioContactoTya({
  variante = 'tya',
  desarrollos = [],
  desarrolloFijo,
  titulo,
  subtitulo,
}: {
  variante?: 'tya' | 'plenares'
  desarrollos?: string[]
  desarrolloFijo?: string
  titulo?: string
  subtitulo?: string
}) {
  const [estado, setEstado] = useState<EstadoForm | null>(null)
  const [pendiente, iniciar] = useTransition()

  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formEl = e.currentTarget
    const entrada = new FormData(formEl)
    const nombre = String(entrada.get('nombre') ?? '').trim()
    const telefono = String(entrada.get('telefono') ?? '').trim()
    const email = String(entrada.get('email') ?? '').trim()
    const desarrollo = (desarrolloFijo ?? String(entrada.get('desarrollo') ?? '').trim()).trim()
    const mensajeCrudo = String(entrada.get('mensaje') ?? '').trim()

    const asunto = desarrollo ? `Interés en ${desarrollo}` : 'Solicitud de información inmobiliaria'
    const cuerpo = [
      telefono ? `Teléfono: ${telefono}` : '',
      desarrollo ? `Desarrollo: ${desarrollo}` : '',
      mensajeCrudo || 'Solicito información de disponibilidad, precios y recorrido guiado.',
    ]
      .filter(Boolean)
      .join('\n')

    const salida = new FormData()
    salida.set('nombre', nombre)
    salida.set('email', email)
    salida.set('asunto', asunto)
    salida.set('mensaje', cuerpo)
    salida.set('aceptaAviso', entrada.get('aceptaAviso') === 'si' ? 'si' : 'no')

    iniciar(async () => {
      const r = await enviarSoporteAccion(salida)
      setEstado(r)
      if (r.ok) formEl.reset()
    })
  }

  const esPlenares = variante === 'plenares'
  const sufijo = esPlenares ? 'pl' : 'tya'

  return (
    <div className={esPlenares ? 'mx-auto max-w-[645px]' : 'grid gap-6 rounded-tarjeta border border-borde bg-fondo p-6 sm:p-8'}>
      {titulo ? (
        <div className={esPlenares ? 'mb-6 text-center' : 'space-y-1.5'}>
          <h2
            className={
              esPlenares
                ? 'font-serif text-3xl font-medium tracking-[0.08em] text-texto uppercase sm:text-4xl'
                : 'titulo-seccion text-2xl text-texto sm:text-3xl'
            }
          >
            {titulo}
          </h2>
          {subtitulo ? <p className="texto-cuerpo text-sm text-tenue">{subtitulo}</p> : null}
        </div>
      ) : null}

      <form method="post" onSubmit={enviar} className="@container grid gap-4">
        {estado?.mensaje ? (
          <Alerta tono={estado.ok ? 'exito' : 'error'}>{estado.mensaje}</Alerta>
        ) : null}

        <div className="grid gap-4 @lg:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor={`contacto_nombre_${sufijo}`} className="text-sm font-medium text-texto">
              Nombre completo*
            </label>
            <input
              id={`contacto_nombre_${sufijo}`}
              name="nombre"
              minLength={2}
              maxLength={120}
              required
              placeholder="Tu nombre y apellidos"
              className={
                esPlenares
                  ? 'h-10 w-full rounded-sm border border-borde-fuerte bg-superficie px-3 text-sm text-texto focus:border-botanico focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-botanico'
                  : 'input-tya text-sm'
              }
            />
          </div>

          <div className="grid gap-1.5">
            <label htmlFor={`contacto_tel_${sufijo}`} className="text-sm font-medium text-texto">
              Teléfono / WhatsApp
            </label>
            <input
              id={`contacto_tel_${sufijo}`}
              name="telefono"
              type="tel"
              maxLength={30}
              placeholder="33 0000 0000"
              className={
                esPlenares
                  ? 'h-10 w-full rounded-sm border border-borde-fuerte bg-superficie px-3 text-sm text-texto focus:border-botanico focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-botanico'
                  : 'input-tya text-sm'
              }
            />
          </div>
        </div>

        <div className={desarrolloFijo ? 'grid gap-1' : 'grid gap-4 @lg:grid-cols-2'}>
          <div className="grid gap-1.5">
            <label htmlFor={`contacto_email_${sufijo}`} className="text-sm font-medium text-texto">
              Correo electrónico*
            </label>
            <input
              id={`contacto_email_${sufijo}`}
              name="email"
              type="email"
              maxLength={254}
              required
              placeholder="correo@ejemplo.com"
              className={
                esPlenares
                  ? 'h-10 w-full rounded-sm border border-borde-fuerte bg-superficie px-3 text-sm text-texto focus:border-botanico focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-botanico'
                  : 'input-tya text-sm'
              }
            />
          </div>

          {!desarrolloFijo ? (
            <div className="grid gap-1.5">
              <label htmlFor={`contacto_desarrollo_${sufijo}`} className="text-sm font-medium text-texto">
                Desarrollo de tu interés
              </label>
              <select
                id={`contacto_desarrollo_${sufijo}`}
                name="desarrollo"
                defaultValue=""
                className="input-tya text-sm"
              >
                <option value="">Selecciona una opción</option>
                {desarrollos.map((nombre) => (
                  <option key={nombre} value={nombre}>
                    {nombre}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        <div className="grid gap-1.5">
          <label htmlFor={`contacto_msg_${sufijo}`} className="text-sm font-medium text-texto">
            Mensaje*
          </label>
          <textarea
            id={`contacto_msg_${sufijo}`}
            name="mensaje"
            rows={esPlenares ? 3 : 4}
            minLength={10}
            maxLength={1800}
            required
            placeholder={
              desarrolloFijo
                ? `Cuéntanos si buscas conocer precios, medidas o agendar recorrido en ${desarrolloFijo}.`
                : 'Indícanos el tipo de lote o plan financiero que te gustaría explorar.'
            }
            className={
              esPlenares
                ? 'w-full rounded-sm border border-borde-fuerte bg-superficie px-3 py-2 text-sm text-texto focus:border-botanico focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-botanico'
                : 'input-tya min-h-24 resize-y text-sm'
            }
          />
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs leading-relaxed text-tenue">
          <input
            type="checkbox"
            name="aceptaAviso"
            value="si"
            required
            className="mt-0.5 size-4 shrink-0 cursor-pointer accent-oscuro"
          />
          <span>
            Acepto que un asesor de Ruiz Inmobiliaria me contacte conforme al{' '}
            <Link href="/aviso-de-privacidad" className="font-semibold text-oscuro underline underline-offset-2">
              Aviso de Privacidad Integral
            </Link>
            .
          </span>
        </label>

        <div className={esPlenares ? 'flex justify-end pt-2' : 'pt-2'}>
          <button
            type="submit"
            disabled={pendiente}
            className={
              esPlenares
                ? 'boton-animado inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-none bg-botanico px-8 text-sm font-medium tracking-wider text-sobre-marca uppercase hover:bg-oscuro disabled:opacity-60 sm:w-1/2'
                : 'boton-primario h-12 w-full cursor-pointer px-8 text-sm disabled:opacity-60 sm:w-auto'
            }
          >
            <span>{pendiente ? 'Enviando…' : 'Enviar mensaje'}</span>
            <IconoFlecha className="flecha-cta size-4" />
          </button>
        </div>
      </form>
    </div>
  )
}
