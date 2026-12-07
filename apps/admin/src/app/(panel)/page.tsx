import { CAPACIDADES, alcanceDe, puede } from '@ruiz/auth'
import { formatearMxn } from '@ruiz/dominio'
import { obtenerAnaliticaCobranza, obtenerResumenDashboard } from '@ruiz/operaciones'
import {
  Alerta,
  AnilloOcupacion,
  GraficaBarras,
  GraficaColumnasSvg,
  IconoBancos,
  IconoBitacora,
  IconoCalculadora,
  IconoCargos,
  IconoClientes,
  IconoContrato,
  IconoConvenios,
  IconoDesarrollos,
  IconoEscudo,
  IconoFlecha,
  IconoLotes,
  IconoPagos,
  IconoSoporte,
  IconoUsuarios,
  IconoVendedores,
  IconoVentas,
  Insignia,
  Tarjeta,
} from '@ruiz/ui'
import Link from 'next/link'
import { contextoDe, requerirStaff } from '@/servidor/auth'

export default async function Inicio() {
  const { actor, nombre } = await requerirStaff()
  const ctx = await contextoDe(actor)
  const [resumen, analitica] = await Promise.all([
    obtenerResumenDashboard(ctx),
    puede(actor, 'ver_pagos') ? obtenerAnaliticaCobranza(ctx) : Promise.resolve(null),
  ])
  const capacidades = CAPACIDADES.filter((c) => alcanceDe(actor, c) !== 'ninguno')
  const totalLotes =
    resumen.lotes.disponibles + resumen.lotes.apartados + resumen.lotes.vendidos + resumen.lotes.bloqueados + resumen.lotes.noDisponibles

  return (
    <div className="grid gap-6">
      <div className="animar-entrada pleca-arquitectonica sombra-tarjeta relative overflow-hidden rounded-none border border-oscuro-suave bg-oscuro p-6 text-sobre-marca sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-none border border-sobre-marca/25 bg-oscuro-suave px-3 py-1 text-xs font-medium text-sobre-marca">
              <IconoEscudo className="size-3.5 text-acento" />
              <span>Sesión verificada con 2FA</span>
            </span>
            <h1 className="text-2xl font-bold tracking-tight uppercase sm:text-3xl">Hola, {nombre}</h1>
            <p className="text-sm text-sobre-marca/80">
              Fecha de operación (México): <span className="font-medium text-sobre-marca">{resumen.fechaMexico}</span>
            </p>
          </div>

          <div className="hidden rounded-none border border-sobre-marca/20 bg-oscuro-suave px-4 py-3 text-right sm:block">
            <p className="inline-flex items-center justify-end gap-2 text-[11px] font-bold tracking-wider text-acento uppercase">
              <span className="pulso-anillo size-2 rounded-full bg-acento text-acento" aria-hidden="true" />
              Inventario activo
            </p>
            <p className="cifra mt-0.5 text-lg font-bold text-sobre-marca">
              {resumen.lotes.disponibles} disponibles de {totalLotes}
            </p>
            <p className="text-[11px] text-sobre-marca/75">Actualización en tiempo real</p>
          </div>
        </div>
      </div>

      {resumen.cobrosEnRevision > 0 ? (
        <Alerta tono="aviso">
          Hay {resumen.cobrosEnRevision} {resumen.cobrosEnRevision === 1 ? 'cobro' : 'cobros'} de pasarela en revisión o por reembolsar.{' '}
          <Link href="/pagos" className="font-semibold underline underline-offset-4">
            Revisar en Pagos
          </Link>
        </Alerta>
      ) : null}

      {resumen.solicitudesArcoPendientes > 0 ? (
        <Alerta>
          Tienes {resumen.solicitudesArcoPendientes} {resumen.solicitudesArcoPendientes === 1 ? 'solicitud ARCO pendiente' : 'solicitudes ARCO pendientes'}.{' '}
          <Link href="/privacidad" className="font-semibold underline underline-offset-4">
            Atender en Privacidad
          </Link>
        </Alerta>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tarjeta interactiva className="animar-entrada escalon-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-tenue uppercase">Inventario de lotes</p>
            <IconoDesarrollos className="size-4 text-marca" />
          </div>
          <p className="cifra mt-1.5 text-2xl font-semibold">{resumen.lotes.disponibles} disponibles</p>
          <p className="mt-1 text-xs text-tenue">
            {resumen.lotes.apartados} apartados · {resumen.lotes.vendidos} vendidos · {resumen.lotes.bloqueados} bloqueados
          </p>
        </Tarjeta>

        {puede(actor, 'ver_ventas') ? (
          <Tarjeta interactiva className="animar-entrada escalon-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-tenue uppercase">Ventas</p>
              <IconoVentas className="size-4 text-marca" />
            </div>
            <p className="cifra mt-1.5 text-2xl font-semibold">{resumen.ventas.activas} activas</p>
            <p className="mt-1 text-xs text-tenue">
              {resumen.ventas.apartadas} apartadas · {resumen.ventas.enEnganche} en enganche · {resumen.ventas.liquidadas} liquidadas
            </p>
          </Tarjeta>
        ) : null}

        {puede(actor, 'ver_pagos') ? (
          <>
            <Tarjeta interactiva className="animar-entrada escalon-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-tenue uppercase">Recaudado del mes</p>
                <IconoPagos className="size-4 text-exito" />
              </div>
              <p className="cifra mt-1.5 text-2xl font-semibold text-marca-fuerte">{formatearMxn(resumen.recaudadoMesCentavos)}</p>
              <p className="mt-1 text-xs text-tenue">Pagos vigentes aplicados</p>
            </Tarjeta>
            <Tarjeta interactiva className="animar-entrada escalon-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-tenue uppercase">Cartera vencida hoy</p>
                <IconoPagos className="size-4 text-peligro" />
              </div>
              <p className="cifra mt-1.5 text-2xl font-semibold text-peligro">{formatearMxn(resumen.carteraVencidaCentavos)}</p>
              <p className="mt-1 text-xs text-tenue">
                {resumen.ventasConAtraso} {resumen.ventasConAtraso === 1 ? 'venta con atraso' : 'ventas con atraso'}
              </p>
            </Tarjeta>
          </>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Tarjeta>
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Distribución del inventario</h2>
            <Insignia tono="marca">{totalLotes} lotes totales</Insignia>
          </div>
          <AnilloOcupacion
            totalTexto={String(totalLotes)}
            subtitulo="lotes"
            segmentos={[
              { etiqueta: 'Disponibles', valor: resumen.lotes.disponibles, claseRelleno: 'stroke-lote-disponible', clasePunto: 'bg-lote-disponible' },
              { etiqueta: 'Apartados', valor: resumen.lotes.apartados, claseRelleno: 'stroke-lote-apartado', clasePunto: 'bg-lote-apartado' },
              { etiqueta: 'Vendidos', valor: resumen.lotes.vendidos, claseRelleno: 'stroke-lote-vendido', clasePunto: 'bg-lote-vendido' },
              {
                etiqueta: 'Bloqueados / otros',
                valor: resumen.lotes.bloqueados + resumen.lotes.noDisponibles,
                claseRelleno: 'stroke-lote-inactivo',
                clasePunto: 'bg-lote-inactivo',
              },
            ]}
          />
        </Tarjeta>

        {puede(actor, 'ver_pagos') ? (
          <Tarjeta>
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-semibold">Pulso de cobranza</h2>
              <Link href="/pagos" className="text-xs font-medium text-marca underline-offset-4 hover:underline">
                Ver detalle →
              </Link>
            </div>
            <GraficaBarras
              items={[
                {
                  etiqueta: 'Recaudación vigente del mes',
                  valorCentavos: resumen.recaudadoMesCentavos,
                  textoValor: formatearMxn(resumen.recaudadoMesCentavos),
                  claseBarra: 'fill-exito',
                },
                {
                  etiqueta: 'Cartera vencida exigible hoy',
                  valorCentavos: resumen.carteraVencidaCentavos,
                  textoValor: formatearMxn(resumen.carteraVencidaCentavos),
                  claseBarra: 'fill-peligro',
                },
              ]}
            />
            {analitica ? (
              <div className="mt-5 border-t border-borde pt-4">
                <GraficaColumnasSvg
                  titulo={
                    analitica.periodoAplicado.porDefecto90Dias
                      ? `Actividad de cobro (últimos 90 días: ${analitica.periodoAplicado.desde} a ${analitica.periodoAplicado.hasta})`
                      : 'Actividad de cobro (últimos días registrados)'
                  }
                  columnas={analitica.serieDiaria.slice(-14).map((d) => ({
                    etiqueta: d.fecha.slice(5),
                    valorPrincipal: d.cajaCentavos,
                    valorSecundario: d.pasarelaCentavos,
                    detalle: `${d.fecha} · ${d.pagos} pagos · Total ${formatearMxn(d.totalCentavos)}`,
                  }))}
                />
              </div>
            ) : null}
          </Tarjeta>
        ) : null}
      </div>

      {(() => {
        const pilares = [
          {
            codigo: '01',
            titulo: 'Operación y Catálogo',
            subtitulo: 'Inventario, cotizaciones, CRM y contratación',
            modulos: [
              {
                visible: puede(actor, 'ver_desarrollos'),
                href: '/desarrollos',
                titulo: 'Catálogo y mapas',
                detalle: 'Desarrollos, planos interactivos y disponibilidad comercial',
                accion: 'Explorar catálogo',
                Icono: IconoDesarrollos,
              },
              {
                visible: puede(actor, 'ver_lotes'),
                href: '/lotes',
                titulo: 'Inventario parcelario',
                detalle: 'Lotes, precios vigentes, bloqueos y estatus actual',
                accion: 'Ver inventario',
                Icono: IconoLotes,
              },
              {
                visible: puede(actor, 'importar_lotes'),
                href: '/lotes/importar',
                titulo: 'Importador CSV',
                detalle: 'Carga masiva validada y actualización de manzanas',
                accion: 'Abrir importador',
                Icono: IconoDesarrollos,
              },
              {
                visible: puede(actor, 'gestionar_cotizaciones'),
                href: '/cotizador',
                titulo: 'Cotizador y cartera',
                detalle: 'Corridas financieras, cartera cotizada y folios PDF',
                accion: 'Abrir cotizador',
                Icono: IconoCalculadora,
              },
              {
                visible: puede(actor, 'ver_clientes'),
                href: '/clientes',
                titulo: 'Expedientes patrimoniales',
                detalle: 'Registro KYC, beneficiarios e invitaciones al portal',
                accion: 'Consultar expedientes',
                Icono: IconoClientes,
              },
              {
                visible: puede(actor, 'apartar_lote'),
                href: '/ventas-externas',
                titulo: 'Apartados rápidos',
                detalle: 'Alta guiada de apartados para asesores y canales',
                accion: 'Registrar apartado',
                Icono: IconoVendedores,
              },
              {
                visible: puede(actor, 'ver_ventas'),
                href: '/ventas',
                titulo: 'Operaciones comerciales',
                detalle: 'Apartados vigentes, enganches, saldos y liquidaciones',
                accion: 'Gestionar operaciones',
                Icono: IconoVentas,
              },
              {
                visible: puede(actor, 'generar_contrato'),
                href: '/contratos',
                titulo: 'Centro de contratos',
                detalle: 'Plantillas legales, firmas y emisión en PDF oficial',
                accion: 'Emitir contratos',
                Icono: IconoContrato,
              },
              {
                visible: puede(actor, 'atender_soporte') || puede(actor, 'gestionar_cotizaciones'),
                href: '/prospectos',
                titulo: 'Embudo CRM',
                detalle: 'Asignación de leads y seguimiento hacia cierre',
                accion: 'Ver prospectos',
                Icono: IconoVendedores,
              },
              {
                visible: puede(actor, 'atender_soporte'),
                href: '/soporte',
                titulo: 'Mesa de atención',
                detalle: 'Tickets de soporte y seguimiento de clientes',
                accion: 'Atender tickets',
                Icono: IconoSoporte,
              },
            ],
          },
          {
            codigo: '02',
            titulo: 'Tesorería y Cobranza',
            subtitulo: 'Caja, conciliación Quentli, cuentas y ajustes',
            modulos: [
              {
                visible: puede(actor, 'ver_pagos'),
                href: '/pagos',
                titulo: 'Caja y pagos',
                detalle: 'Cobros en efectivo, SPEI, Quentli y recibos cifrados',
                accion: 'Conciliar pagos',
                Icono: IconoPagos,
              },
              {
                visible: puede(actor, 'ver_pagos') || puede(actor, 'crear_convenio'),
                href: '/convenios',
                titulo: 'Convenios y prórrogas',
                detalle: 'Reestructuras autorizadas y recalendarización de cuotas',
                accion: 'Revisar convenios',
                Icono: IconoConvenios,
              },
              {
                visible: puede(actor, 'gestionar_cuentas_bancarias'),
                href: '/cuentas-bancarias',
                titulo: 'Cuentas beneficiarias',
                detalle: 'Cuentas SPEI autorizadas para depósitos y referencia',
                accion: 'Configurar cuentas',
                Icono: IconoBancos,
              },
              {
                visible: puede(actor, 'gestionar_cargos_extra'),
                href: '/cargos-extra',
                titulo: 'Cargos y ajustes',
                detalle: 'Gastos administrativos, intereses moratorios y notas',
                accion: 'Administrar cargos',
                Icono: IconoCargos,
              },
            ],
          },
          {
            codigo: '03',
            titulo: 'Gobierno e Integridad',
            subtitulo: 'Auditoría criptográfica, ARCO, accesos y 2FA',
            modulos: [
              {
                visible: puede(actor, 'gestionar_arco') || puede(actor, 'administrar_usuarios'),
                href: '/privacidad',
                titulo: 'Privacidad LFPDPPP',
                detalle: 'Solicitudes ARCO, resguardo legal y consentimientos',
                accion: 'Gestionar ARCO',
                Icono: IconoEscudo,
              },
              {
                visible: puede(actor, 'ver_bitacora'),
                href: '/integridad',
                titulo: 'Integridad y respaldos',
                detalle: 'Verificación de cadena hash, snapshots y copias',
                accion: 'Verificar integridad',
                Icono: IconoEscudo,
              },
              {
                visible: puede(actor, 'ver_bitacora'),
                href: '/bitacora',
                titulo: 'Bitácora auditable',
                detalle: 'Registro cronológico inmutable de eventos críticos',
                accion: 'Consultar registros',
                Icono: IconoBitacora,
              },
              {
                visible: puede(actor, 'administrar_usuarios'),
                href: '/usuarios',
                titulo: 'Control de personal y roles',
                detalle: 'Altas internas, matriz RBAC y doble factor obligatorio',
                accion: 'Administrar personal',
                Icono: IconoUsuarios,
              },
              {
                visible: true,
                href: '/mi-cuenta',
                titulo: 'Seguridad de sesión',
                detalle: 'Rotación de contraseña y dispositivo TOTP 2FA',
                accion: 'Configurar seguridad',
                Icono: IconoEscudo,
              },
            ],
          },
        ]
          .map((p) => ({ ...p, visibles: p.modulos.filter((m) => m.visible) }))
          .filter((p) => p.visibles.length > 0)

        return (
          <section aria-labelledby="titulo-menu-funciones" className="animar-entrada escalon-4 grid gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-borde pb-3">
              <div>
                <p className="text-[11px] font-bold tracking-wider text-botanico uppercase">Arquitectura modular</p>
                <h2 id="titulo-menu-funciones" className="mt-0.5 text-lg font-bold tracking-tight text-texto uppercase">
                  Menú de funciones y módulos del sistema
                </h2>
              </div>
              <p className="text-xs text-tenue">
                Accesos ordenados por área operativa y filtrados según tus capacidades RBAC activas.
              </p>
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              {pilares.map((pilar) => (
                <Tarjeta key={pilar.codigo} className="grid content-start gap-3.5 p-5">
                  <div className="flex items-start justify-between gap-2 border-b border-borde pb-3">
                    <div>
                      <span className="inline-block bg-oscuro px-2 py-0.5 text-[10px] font-bold tracking-wider text-acento uppercase">
                        {pilar.codigo} · Área
                      </span>
                      <h3 className="mt-1.5 text-sm font-bold tracking-tight text-texto uppercase">{pilar.titulo}</h3>
                      <p className="mt-0.5 text-xs text-tenue">{pilar.subtitulo}</p>
                    </div>
                    <span className="cifra border border-borde bg-fondo px-2 py-0.5 text-xs font-semibold text-texto">
                      {pilar.visibles.length}
                    </span>
                  </div>

                  <div className="grid gap-2.5">
                    {pilar.visibles.map(({ href, titulo, detalle, accion, Icono }) => (
                      <div key={href} className="tarjeta-funcion flex items-start justify-between gap-3 border border-borde bg-fondo p-3.5">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center bg-marca-suave text-marca-fuerte">
                            <Icono className="size-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-texto">{titulo}</p>
                            <p className="mt-0.5 text-xs leading-snug text-tenue">{detalle}</p>
                          </div>
                        </div>
                        <Link
                          href={href}
                          className="inline-flex shrink-0 items-center gap-1 border border-borde bg-superficie px-2.5 py-1.5 text-[11px] font-semibold text-editorial transition-colors hover:border-marca/50 hover:text-marca-fuerte"
                        >
                          <span>{accion}</span>
                          <IconoFlecha className="tarjeta-funcion-indicador size-3" />
                        </Link>
                      </div>
                    ))}
                  </div>
                </Tarjeta>
              ))}
            </div>
          </section>
        )
      })()}

      <Tarjeta>
        <details>
          <summary className="cursor-pointer font-semibold">Capacidades activas de tu rol ({capacidades.length})</summary>
          <ul className="mt-3 flex flex-wrap gap-2 text-xs">
            {capacidades.map((c) => (
              <li key={c} className="rounded-none border border-borde bg-fondo px-2.5 py-0.5 font-mono">
                {c}
                {alcanceDe(actor, c) === 'propios' ? ' (propios)' : ''}
              </li>
            ))}
          </ul>
        </details>
      </Tarjeta>
    </div>
  )
}
