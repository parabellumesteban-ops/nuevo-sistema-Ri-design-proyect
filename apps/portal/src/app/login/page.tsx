import type { Metadata } from 'next'
import { Alerta, IconoContrato, IconoEscudo, IconoPagos, LogotipoRuiz, SelloSeguridad } from '@ruiz/ui'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { actorCliente } from '@/servidor/auth'
import { FormularioLogin } from './formulario'

export const metadata: Metadata = {
  title: 'Acceso al portal',
  robots: { index: false, follow: false },
}

/** Lo que la persona puede hacer al entrar: cada punto es una función real del portal. */
const AL_ENTRAR = [
  { icono: IconoPagos, texto: 'Ver tu saldo, pagar en línea y descargar recibos' },
  { icono: IconoContrato, texto: 'Consultar tus lotes y tu contrato vigente' },
  { icono: IconoEscudo, texto: 'Administrar tus datos y derechos ARCO' },
] as const

export default async function PaginaLogin({ searchParams }: { searchParams: Promise<{ motivo?: string; invitado?: string }> }) {
  const s = await actorCliente()
  if (s.estado === 'ok') redirect('/mis-lotes')
  if (s.estado === 'falta_consentimiento') redirect('/consentimiento')
  const { motivo, invitado } = await searchParams
  /** Credenciales demo inyectadas exclusivamente fuera de producción para evitar exposición en bundles públicos. */
  const demo = process.env.NODE_ENV !== 'production' ? { email: 'cliente@ruiz.test', password: 'PortalCliente2026Seguro!' } : undefined

  return (
    <main className="superficie-calma min-h-[calc(100dvh-4.5rem)] px-4 py-10 sm:px-6 lg:py-16">
      <div className="animar-entrada sombra-elevada mx-auto grid w-full max-w-5xl overflow-hidden rounded-tarjeta bg-superficie lg:grid-cols-[1fr_1.05fr]">
        <aside className="relative isolate hidden flex-col justify-between gap-10 overflow-hidden bg-profundo p-10 text-sobre-marca lg:flex">
          <img
            src="/imagenes/producto-lotes.jpg"
            alt=""
            aria-hidden="true"
            className="animar-kenburns absolute inset-0 -z-20 size-full object-cover"
          />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-b from-profundo/80 via-profundo/70 to-profundo/95" />

          <LogotipoRuiz subtitulo="Portal de clientes" claro />

          <div className="grid gap-6">
            <h2 className="titulo-display text-3xl">Tu patrimonio, claro en todo momento.</h2>
            <ul className="grid gap-3.5 text-sm text-sobre-marca/90">
              {AL_ENTRAR.map(({ icono: Icono, texto }) => (
                <li key={texto} className="flex items-center gap-3">
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-sobre-marca/10 text-acento">
                    <Icono className="size-4" />
                  </span>
                  <span>{texto}</span>
                </li>
              ))}
            </ul>
          </div>

          <Link href="/desarrollos" className="w-fit text-sm text-sobre-marca/75 underline-offset-4 hover:text-sobre-marca hover:underline">
            Ver desarrollos disponibles
          </Link>
        </aside>

        <div className="grid content-center p-7 sm:p-10 lg:p-12">
          <div className="mb-8 grid gap-3">
            <SelloSeguridad texto="Conexión cifrada" className="w-fit" />
            <h1 className="titulo-seccion text-3xl text-texto">Portal de clientes</h1>
            <p className="texto-cuerpo text-sm text-tenue">Entra con el correo y la contraseña que registraste al activar tu invitación.</p>
          </div>

          {invitado === '1' ? <Alerta tono="exito" className="mb-4">Tu cuenta fue activada. Inicia sesión con tu contraseña.</Alerta> : null}
          {motivo === 'sin-acceso' ? <Alerta className="mb-4">Esta cuenta no corresponde a un expediente activo de cliente.</Alerta> : null}

          <FormularioLogin demo={demo} />

          <p className="mt-8 border-t border-borde pt-5 text-sm text-tenue">
            ¿Aún no tienes invitación?{' '}
            <Link href="/soporte" className="font-semibold text-oscuro underline decoration-acento underline-offset-4">
              Solicita asistencia
            </Link>
          </p>
        </div>
      </div>
    </main>
  )
}
