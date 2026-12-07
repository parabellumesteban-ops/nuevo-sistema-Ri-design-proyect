import { puede } from '@ruiz/auth'
import { SelloSeguridad } from '@ruiz/ui'
import type { ReactNode } from 'react'
import { requerirStaff } from '@/servidor/auth'
import { BotonSalir } from './salir'
import { BarraContextualAdmin, type EnlaceSidebar, SidebarPanel } from './sidebar'

export const ETIQUETA_ROL = {
  admin: 'Administrador',
  finanzas: 'Finanzas',
  vendedor: 'Vendedor',
  vendedor_externo: 'Vendedor externo',
  contratos: 'Contratos',
  cobranza_caja: 'Cobranza / caja',
  desarrollo_ri: 'Desarrollo RI',
} as const

export default async function DisenoPanel({ children }: { children: ReactNode }) {
  const { actor, nombre, requiereCambioPassword } = await requerirStaff({ permitirCambioPasswordPendiente: true })

  const candidatos: (EnlaceSidebar & { visible: boolean })[] = [
    { href: '/', etiqueta: 'Inicio', grupo: 'Operación', visible: true },
    { href: '/desarrollos', etiqueta: 'Desarrollos', grupo: 'Operación', visible: puede(actor, 'ver_desarrollos') },
    { href: '/lotes', etiqueta: 'Lotes', grupo: 'Operación', visible: puede(actor, 'ver_lotes') },
    { href: '/clientes', etiqueta: 'Clientes', grupo: 'Operación', visible: puede(actor, 'ver_clientes') },
    { href: '/cotizador', etiqueta: 'Cotizador y cartera', grupo: 'Operación', visible: puede(actor, 'gestionar_cotizaciones') },
    { href: '/ventas-externas', etiqueta: 'Apartados rápidos', grupo: 'Operación', visible: puede(actor, 'apartar_lote') },
    { href: '/ventas', etiqueta: 'Ventas', grupo: 'Operación', visible: puede(actor, 'ver_ventas') },
    { href: '/contratos', etiqueta: 'Contratos', grupo: 'Operación', visible: puede(actor, 'generar_contrato') },
    { href: '/prospectos', etiqueta: 'Prospectos CRM', grupo: 'Operación', visible: puede(actor, 'atender_soporte') || puede(actor, 'gestionar_cotizaciones') },
    { href: '/soporte', etiqueta: 'Soporte', grupo: 'Operación', visible: puede(actor, 'atender_soporte') },
    { href: '/pagos', etiqueta: 'Pagos', grupo: 'Tesorería', visible: puede(actor, 'ver_pagos') },
    { href: '/convenios', etiqueta: 'Convenios', grupo: 'Tesorería', visible: puede(actor, 'ver_pagos') || puede(actor, 'crear_convenio') },
    { href: '/cuentas-bancarias', etiqueta: 'Cuentas', grupo: 'Tesorería', visible: puede(actor, 'gestionar_cuentas_bancarias') },
    { href: '/cargos-extra', etiqueta: 'Cargos', grupo: 'Tesorería', visible: puede(actor, 'gestionar_cargos_extra') },
    { href: '/privacidad', etiqueta: 'Privacidad', grupo: 'Gobierno', visible: puede(actor, 'gestionar_arco') || puede(actor, 'administrar_usuarios') },
    {
      href: '/configuracion',
      etiqueta: 'Configuración y portal',
      grupo: 'Gobierno',
      visible: puede(actor, 'gestionar_configuracion_sistema') || puede(actor, 'gestionar_contenido_portal'),
    },
    { href: '/integridad', etiqueta: 'Integridad y respaldos', grupo: 'Gobierno', visible: puede(actor, 'ver_bitacora') },
    { href: '/bitacora', etiqueta: 'Bitácora', grupo: 'Gobierno', visible: puede(actor, 'ver_bitacora') },
    // Ocultar no es proteger: la página y cada operación vuelven a autorizar.
    { href: '/usuarios', etiqueta: 'Usuarios', grupo: 'Gobierno', visible: puede(actor, 'administrar_usuarios') },
    { href: '/mi-cuenta', etiqueta: 'Mi cuenta', grupo: 'Gobierno', visible: true },
  ]

  const enlaces: EnlaceSidebar[] = candidatos.filter((c) => c.visible).map(({ href, etiqueta, grupo }) => ({ href, etiqueta, grupo }))

  return (
    <div className="superficie-calma relative min-h-dvh md:flex">
      <a
        href="#contenido-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:border focus:border-acento focus:bg-oscuro focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-sobre-marca"
      >
        Saltar al contenido principal
      </a>
      <SidebarPanel enlaces={enlaces} nombre={nombre} etiquetaRol={ETIQUETA_ROL[actor.rol]} botonSalir={<BotonSalir />} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 hidden h-14 items-center justify-between gap-4 border-b border-oscuro-suave bg-oscuro px-8 text-sobre-marca md:flex">
          <BarraContextualAdmin enlaces={enlaces} />
          {/* En tableta no cabe junto a la barra contextual: se muestra desde lg. */}
          <SelloSeguridad texto="Doble factor verificado" className="hidden shrink-0 border-sobre-marca/25 bg-oscuro-suave text-sobre-marca lg:inline-flex" />
        </header>
        <main id="contenido-principal" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-8 focus:outline-none">
          <div className="mx-auto max-w-6xl">
            {requiereCambioPassword ? (
              <div role="alert" className="mb-6 border border-peligro/40 bg-peligro-fondo px-4 py-3 text-sm text-peligro">
                Tu contraseña actual es temporal. Actualízala en <strong>Mi cuenta</strong> para habilitar todo el panel operativo.
              </div>
            ) : null}
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}
