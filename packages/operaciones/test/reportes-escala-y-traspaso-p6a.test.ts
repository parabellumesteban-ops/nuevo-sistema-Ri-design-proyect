import { inflateSync } from 'node:zlib'
import { esquema } from '@ruiz/db'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import * as operaciones from '../src'
import {
  apartarLote,
  condonarRecargo,
  crearCliente,
  formalizarVenta,
  generarEstadoCuentaVentaPdf,
  listarClientes,
  listarCotizaciones,
  listarProspectos,
  obtenerAnaliticaCobranza,
  obtenerCarteraVendedor,
  obtenerEstadoCuentaVenta,
  obtenerMiVentaPortal,
  registrarPagoCaja,
  traspasarVenta,
} from '../src'
import {
  AHORA,
  contexto,
  crearDesarrolloDePrueba,
  crearLoteDePrueba,
  crearStaffDePrueba,
  crearUsuarioDePrueba,
  usarBase,
} from './apoyo'

interface AnaliticaConPeriodo {
  resumen: { totalPagos: number; montoTotalCentavos: number; cajaCentavos: number; pasarelaCentavos: number }
  serieDiaria: { fecha: string; pagos: number; cajaCentavos: number; pasarelaCentavos: number; totalCentavos: number }[]
  porFormaPago: { formaPago: string; pagos: number; montoCentavos: number }[]
  porCuenta: { cuentaNombre: string; banco: string; pagos: number; montoCentavos: number }[]
  periodoAplicado?: { desde: string | null; hasta: string | null; porDefecto90Dias: boolean }
}

interface ModuloP6A {
  listarVentasPaginado?: (
    ctx: ReturnType<typeof contexto>,
    entrada?: { pagina?: number; porPagina?: number; estado?: string; busqueda?: string },
  ) => Promise<{
    ventas: { id: number; estado: string }[]
    totalFiltrado: number
    pagina: number
    porPagina: number
    totalPaginas: number
    contadores: { total: number; apartadasOEnganche: number; activas: number; liquidadas: number; canceladas: number }
  }>
  listarLotesDisponiblesCotizador?: (
    ctx: ReturnType<typeof contexto>,
    entrada?: { desarrolloId?: number },
  ) => Promise<{ id: number; desarrolloId: number; clave: string }[]>
  listarClientesPaginado?: (
    ctx: ReturnType<typeof contexto>,
    entrada?: { busqueda?: string; pagina?: number; porPagina?: number },
  ) => Promise<{
    clientes: { id: number; nombreCompleto: string }[]
    total: number
    conCorreo: number
    conTelefono: number
    pagina: number
    porPagina: number
    totalPaginas: number
  }>
  ensamblarDatosEstadoCuentaPdf?: (
    ctx: ReturnType<typeof contexto>,
    entrada: unknown,
  ) => Promise<{
    motivoDescuento: string | null
    descuentoCentavos: number
    pagadoTitularesAnterioresCentavos?: number
    pagos: { id: number; referenciaExterna: string | null; montoCentavos: number }[]
    ajustes: { id: number; motivo: string; montoCentavos: number }[]
  }>
}

function extraerTextoPdf(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes)
  const fragmentos: string[] = [buf.toString('latin1')]
  const marcaStream = Buffer.from('stream')
  const marcaEnd = Buffer.from('endstream')
  let pos = 0
  while (pos < buf.length) {
    const inicio = buf.indexOf(marcaStream, pos)
    if (inicio < 0) break
    let inicioDatos = inicio + marcaStream.length
    if (buf[inicioDatos] === 0x0d && buf[inicioDatos + 1] === 0x0a) inicioDatos += 2
    else if (buf[inicioDatos] === 0x0a) inicioDatos += 1
    const fin = buf.indexOf(marcaEnd, inicioDatos)
    if (fin < 0) break
    const bloque = buf.subarray(inicioDatos, fin)
    try {
      const descomprimido = inflateSync(bloque).toString('latin1')
      fragmentos.push(descomprimido)
      // Reconstruir líneas completas de cada arreglo kerning [<hex> ajuste <hex> ...] TJ de React-PDF/PDFKit
      for (const tj of descomprimido.matchAll(/\[([^\]]+)\]\s*TJ/g)) {
        const linea = [...(tj[1] ?? '').matchAll(/<([0-9a-fA-F]+)>/g)]
          .map((m) => Buffer.from(m[1]!, 'hex').toString('latin1'))
          .join('')
        if (linea) fragmentos.push(linea)
      }
    } catch {
      // Bloque no comprimido con FlateDecode
    }
    pos = fin + marcaEnd.length
  }
  return fragmentos.join('\n')
}

describe('P6-A — Analitica SQL 90d (F-17), contadores/buscadores sin truncamiento (F-18) y aislamiento PDF post-traspaso (F-19)', () => {
  const { db } = usarBase()

  it('1. (F-17) obtenerAnaliticaCobranza agrega en SQL sin truncar a 5,000 filas y aplica ventana por defecto de 90 dias', async () => {
    const admin = await crearStaffDePrueba(db, 'admin')
    const ctxAdmin = contexto(db, admin, AHORA)
    const des = await crearDesarrolloDePrueba(db, admin, { clave: 'ANL90' })
    const lote = await crearLoteDePrueba(db, admin, des.id, { manzana: 'A', numero: '1', clave: 'A-1' })
    const cli = await crearCliente(ctxAdmin, { nombre: 'Sofia', apellidoPaterno: 'Analitica' })
    const venta = await apartarLote(ctxAdmin, { loteId: lote.id, clienteId: cli.id })

    // Insertar 5,000 pagos historicos antiguos (2020-01-15) + 5 pagos recientes (2026-11-10)
    await db.transaction(async (tx) => {
      for (let loteIdx = 0; loteIdx < 5; loteIdx++) {
        const filasPago = Array.from({ length: 1000 }, () => ({
          ventaId: venta.id,
          clienteId: cli.id,
          fechaPago: '2020-01-15',
          montoCentavos: 10_000,
          formaPago: 'efectivo' as const,
          origen: 'caja' as const,
          estado: 'vigente' as const,
          registradoPor: admin.usuarioId,
        }))
        const insertados = await tx
          .insert(esquema.pagos)
          .values(filasPago)
          .returning({ id: esquema.pagos.id, montoCentavos: esquema.pagos.montoCentavos })
        await tx.insert(esquema.aplicacionesPago).values(
          insertados.map((p) => ({
            pagoId: p.id,
            cuotaId: null,
            concepto: 'servicios' as const,
            montoCentavos: p.montoCentavos,
          })),
        )
      }

      const recientes = await tx
        .insert(esquema.pagos)
        .values(
          Array.from({ length: 5 }, () => ({
            ventaId: venta.id,
            clienteId: cli.id,
            fechaPago: '2026-11-10',
            montoCentavos: 25_000,
            formaPago: 'tarjeta' as const,
            origen: 'pasarela' as const,
            estado: 'vigente' as const,
            registradoPor: admin.usuarioId,
          })),
        )
        .returning({ id: esquema.pagos.id, montoCentavos: esquema.pagos.montoCentavos })
      await tx.insert(esquema.aplicacionesPago).values(
        recientes.map((p) => ({
          pagoId: p.id,
          cuotaId: null,
          concepto: 'servicios' as const,
          montoCentavos: p.montoCentavos,
        })),
      )
    })

    // Sin filtro de fechas: debe aplicar ventana por defecto de 90 dias (2026-08-14 .. 2026-11-11)
    const analitica90 = (await obtenerAnaliticaCobranza(ctxAdmin)) as AnaliticaConPeriodo
    expect(analitica90.periodoAplicado).toEqual({
      desde: '2026-08-14',
      hasta: '2026-11-11',
      porDefecto90Dias: true,
    })
    expect(analitica90.resumen.totalPagos).toBe(5)
    expect(analitica90.resumen.pasarelaCentavos).toBe(125_000)
    expect(analitica90.resumen.cajaCentavos).toBe(0)
    expect(analitica90.serieDiaria.map((d) => d.fecha)).toContain('2026-11-10')
    expect(analitica90.serieDiaria.map((d) => d.fecha)).not.toContain('2020-01-15')

    // Con rango historico completo: agrega los 5,005 pagos en SQL sin truncar en 5,000
    const analiticaTotal = (await obtenerAnaliticaCobranza(ctxAdmin, {
      desde: '2020-01-01',
      hasta: '2026-12-31',
    })) as AnaliticaConPeriodo
    expect(analiticaTotal.periodoAplicado).toEqual({
      desde: '2020-01-01',
      hasta: '2026-12-31',
      porDefecto90Dias: false,
    })
    expect(analiticaTotal.resumen.totalPagos).toBe(5005)
    expect(analiticaTotal.resumen.montoTotalCentavos).toBe(50_125_000)
    expect(analiticaTotal.resumen.cajaCentavos).toBe(50_000_000)
    expect(analiticaTotal.resumen.pasarelaCentavos).toBe(125_000)
  })

  it('2. (F-18) listarVentasPaginado, listarLotesDisponiblesCotizador y listarClientesPaginado superan los topes de 200 y 150 filas', async () => {
    const mod = operaciones as unknown as ModuloP6A
    expect(typeof mod.listarVentasPaginado).toBe('function')
    expect(typeof mod.listarLotesDisponiblesCotizador).toBe('function')
    expect(typeof mod.listarClientesPaginado).toBe('function')

    const admin = await crearStaffDePrueba(db, 'admin')
    const ctxAdmin = contexto(db, admin, AHORA)
    const desDisp = await crearDesarrolloDePrueba(db, admin, { clave: 'DISP160' })
    const desVentas = await crearDesarrolloDePrueba(db, admin, { clave: 'VTA205' })

    // 160 lotes disponibles en desDisp
    await db.insert(esquema.lotes).values(
      Array.from({ length: 160 }, (_, i) => ({
        desarrolloId: desDisp.id,
        manzana: String(Math.floor(i / 20) + 1),
        numero: String((i % 20) + 1),
        clave: `D-${i + 1}`,
        superficieM2: '120.00',
        precioM2Centavos: 250_000,
        precioCentavos: 30_000_000,
        estado: 'disponible' as const,
      })),
    )

    // 205 lotes para 205 ventas en desVentas
    const lotesVenta = await db
      .insert(esquema.lotes)
      .values(
        Array.from({ length: 205 }, (_, i) => ({
          desarrolloId: desVentas.id,
          manzana: String(Math.floor(i / 25) + 1),
          numero: String((i % 25) + 1),
          clave: `V-${i + 1}`,
          superficieM2: '120.00',
          precioM2Centavos: 250_000,
          precioCentavos: 30_000_000,
          estado: (i < 100 ? 'apartado' : 'vendido') as 'apartado' | 'vendido',
        })),
      )
      .returning({ id: esquema.lotes.id })

    // 205 clientes activos (el #205 al final alfabeticamente: ZunigaFinal205)
    const clientesSembrados = await db
      .insert(esquema.clientes)
      .values(
        Array.from({ length: 205 }, (_, i) => ({
          nombre: `Cliente${String(i + 1).padStart(3, '0')}`,
          apellidoPaterno: i === 204 ? 'ZunigaFinal205' : `Apellido${String(i + 1).padStart(3, '0')}`,
          email: i === 204 ? 'zuniga205@ruiz.test' : `cli${i + 1}@ruiz.test`,
          telefono: `331000${String(i + 1).padStart(4, '0')}`,
          estado: 'activo' as const,
          vendedorUsuarioId: admin.usuarioId,
          createdBy: admin.usuarioId,
        })),
      )
      .returning({ id: esquema.clientes.id })

    // 205 ventas: 100 apartada, 60 activa, 45 liquidada
    const venceApartado = new Date(AHORA.getTime() + 72 * 3_600_000)
    await db.insert(esquema.ventas).values(
      lotesVenta.map((l, i) => {
        const estado = i < 100 ? ('apartada' as const) : i < 160 ? ('activa' as const) : ('liquidada' as const)
        const formalizada = estado !== 'apartada'
        return {
          loteId: l.id,
          clienteId: clientesSembrados[i]!.id,
          estado,
          origen: 'staff' as const,
          vendedorUsuarioId: admin.usuarioId,
          precioListaCentavos: 30_000_000,
          descuentoCentavos: 0,
          precioCentavos: 30_000_000,
          apartadoCentavos: 200_000,
          apartadoVenceAt: venceApartado,
          ...(formalizada
            ? {
                engancheCentavos: 3_000_000,
                engancheVenceFecha: '2026-12-01',
                plazoMeses: 24,
                fechaPrimeraCuota: '2027-01-01',
                diasTolerancia: 5,
                recargoTarifaCentavos: 50_000,
                recargoPeriodoDias: 30,
                fechaContrato: '2026-11-11',
                formalizadaAt: AHORA,
                formalizadaPor: admin.usuarioId,
              }
            : {}),
          createdBy: admin.usuarioId,
        }
      }),
    )

    // Cotizador: los 160 lotes del desarrollo elegido sin tope de 150
    const lotesCot = await mod.listarLotesDisponiblesCotizador!(ctxAdmin, { desarrolloId: desDisp.id })
    expect(lotesCot).toHaveLength(160)

    // Clientes paginados y buscador en servidor para el cliente #205
    const cliPag = await mod.listarClientesPaginado!(ctxAdmin, { pagina: 1, porPagina: 50 })
    expect(cliPag.total).toBeGreaterThanOrEqual(205)
    expect(cliPag.clientes).toHaveLength(50)
    expect(cliPag.totalPaginas).toBeGreaterThanOrEqual(5)
    const encontrado205 = await listarClientes(ctxAdmin, { busqueda: 'ZunigaFinal205' })
    expect(encontrado205.some((c) => c.email === 'zuniga205@ruiz.test')).toBe(true)

    // Ventas paginadas + contadores globales con COUNT ... FILTER en SQL
    const vPag = await mod.listarVentasPaginado!(ctxAdmin, { pagina: 1, porPagina: 50 })
    expect(vPag.ventas).toHaveLength(50)
    expect(vPag.contadores.total).toBeGreaterThanOrEqual(205)
    expect(vPag.contadores.apartadasOEnganche).toBeGreaterThanOrEqual(100)
    expect(vPag.contadores.activas).toBeGreaterThanOrEqual(60)
    expect(vPag.contadores.liquidadas).toBeGreaterThanOrEqual(45)
  })

  it('3. (F-18) obtenerCarteraVendedor calcula KPIs y filtra en SQL sin perder registros de un vendedor cuando existen > 200 globales', async () => {
    const admin = await crearStaffDePrueba(db, 'admin')
    const vendedorA = await crearStaffDePrueba(db, 'vendedor')
    const ctxAdmin = contexto(db, admin, AHORA)
    const ctxVendedorA = contexto(db, vendedorA, AHORA)

    const des = await crearDesarrolloDePrueba(db, admin, { clave: 'CART' })
    const loteBase = await crearLoteDePrueba(db, admin, des.id, { manzana: 'C', numero: '1', clave: 'C-1' })
    const loteV1 = await crearLoteDePrueba(db, admin, des.id, { manzana: 'C', numero: '2', clave: 'C-2' })
    const loteV2 = await crearLoteDePrueba(db, admin, des.id, { manzana: 'C', numero: '3', clave: 'C-3' })
    const cliA = await crearCliente(ctxVendedorA, { nombre: 'Cliente', apellidoPaterno: 'Buscable Cartera', email: 'buscable@ruiz.test' })

    // 3 prospectos activos de vendedorA (uno buscable)
    await db.insert(esquema.prospectos).values([
      { nombre: 'Prospecto Buscable Cartera', email: 'pb1@ruiz.test', telefono: '3311111111', etapa: 'nuevo', asignadoA: vendedorA.usuarioId },
      { nombre: 'Prospecto Dos', email: 'pb2@ruiz.test', telefono: '3311111112', etapa: 'contactado', asignadoA: vendedorA.usuarioId },
      { nombre: 'Prospecto Tres', email: 'pb3@ruiz.test', telefono: '3311111113', etapa: 'cotizado', asignadoA: vendedorA.usuarioId },
    ])

    // 2 cotizaciones vigentes ($300,000 c/u) + 1 convertida_apartado de vendedorA
    await db.insert(esquema.cotizaciones).values([
      {
        vendedorUsuarioId: vendedorA.usuarioId,
        loteId: loteBase.id,
        nombreCliente: 'Cliente',
        apellidoPaternoCliente: 'Buscable Cartera',
        telefonoCliente: '3312345678',
        precioListaCentavos: 30_000_000,
        descuentoCentavos: 0,
        precioFinalCentavos: 30_000_000,
        apartadoCentavos: 200_000,
        engancheCentavos: 3_000_000,
        saldoFinanciadoCentavos: 27_000_000,
        plazoMeses: 24,
        mensualidadBaseCentavos: 1_125_000,
        ultimaMensualidadCentavos: 1_125_000,
        fechaPrimeraCuota: '2027-01-01',
        vigenciaHasta: '2026-11-30',
        estado: 'vigente',
      },
      {
        vendedorUsuarioId: vendedorA.usuarioId,
        loteId: loteBase.id,
        nombreCliente: 'Laura',
        apellidoPaternoCliente: 'CarteraDos',
        telefonoCliente: '3312345679',
        precioListaCentavos: 30_000_000,
        descuentoCentavos: 0,
        precioFinalCentavos: 30_000_000,
        apartadoCentavos: 200_000,
        engancheCentavos: 3_000_000,
        saldoFinanciadoCentavos: 27_000_000,
        plazoMeses: 24,
        mensualidadBaseCentavos: 1_125_000,
        ultimaMensualidadCentavos: 1_125_000,
        fechaPrimeraCuota: '2027-01-01',
        vigenciaHasta: '2026-11-30',
        estado: 'vigente',
      },
      {
        vendedorUsuarioId: vendedorA.usuarioId,
        loteId: loteBase.id,
        nombreCliente: 'Carlos',
        apellidoPaternoCliente: 'Convertido',
        telefonoCliente: '3312345680',
        precioListaCentavos: 30_000_000,
        descuentoCentavos: 0,
        precioFinalCentavos: 30_000_000,
        apartadoCentavos: 200_000,
        engancheCentavos: 3_000_000,
        saldoFinanciadoCentavos: 27_000_000,
        plazoMeses: 24,
        mensualidadBaseCentavos: 1_125_000,
        ultimaMensualidadCentavos: 1_125_000,
        fechaPrimeraCuota: '2027-01-01',
        vigenciaHasta: '2026-11-30',
        estado: 'convertida_apartado',
      },
    ])

    // 2 ventas de vendedorA (1 apartada, 1 activa)
    const venceApartado = new Date(AHORA.getTime() + 72 * 3_600_000)
    await db.insert(esquema.ventas).values([
      {
        loteId: loteV1.id,
        clienteId: cliA.id,
        estado: 'apartada',
        origen: 'staff',
        vendedorUsuarioId: vendedorA.usuarioId,
        precioListaCentavos: 30_000_000,
        descuentoCentavos: 0,
        precioCentavos: 30_000_000,
        apartadoCentavos: 200_000,
        apartadoVenceAt: venceApartado,
        createdBy: vendedorA.usuarioId,
      },
      {
        loteId: loteV2.id,
        clienteId: cliA.id,
        estado: 'activa',
        origen: 'staff',
        vendedorUsuarioId: vendedorA.usuarioId,
        precioListaCentavos: 30_000_000,
        descuentoCentavos: 0,
        precioCentavos: 30_000_000,
        apartadoCentavos: 200_000,
        apartadoVenceAt: venceApartado,
        engancheCentavos: 3_000_000,
        engancheVenceFecha: '2026-12-01',
        plazoMeses: 24,
        fechaPrimeraCuota: '2027-01-01',
        diasTolerancia: 5,
        recargoTarifaCentavos: 50_000,
        recargoPeriodoDias: 30,
        fechaContrato: '2026-11-11',
        formalizadaAt: AHORA,
        formalizadaPor: admin.usuarioId,
        createdBy: vendedorA.usuarioId,
      },
    ])

    // Sembrar 210 prospectos y 210 cotizaciones posteriores asignados a admin para desplazar el top 150/200 global
    await db.insert(esquema.prospectos).values(
      Array.from({ length: 210 }, (_, i) => ({
        nombre: `Relleno Global ${i + 1}`,
        email: `relleno.p${i + 1}@ruiz.test`,
        etapa: 'nuevo' as const,
        asignadoA: admin.usuarioId,
      })),
    )
    await db.insert(esquema.cotizaciones).values(
      Array.from({ length: 210 }, (_, i) => ({
        vendedorUsuarioId: admin.usuarioId,
        loteId: loteBase.id,
        nombreCliente: `Relleno${i + 1}`,
        apellidoPaternoCliente: 'AdminGlobal',
        telefonoCliente: `339999${String(i + 1).padStart(4, '0')}`,
        precioListaCentavos: 20_000_000,
        descuentoCentavos: 0,
        precioFinalCentavos: 20_000_000,
        apartadoCentavos: 200_000,
        engancheCentavos: 2_000_000,
        saldoFinanciadoCentavos: 18_000_000,
        plazoMeses: 12,
        mensualidadBaseCentavos: 1_500_000,
        ultimaMensualidadCentavos: 1_500_000,
        fechaPrimeraCuota: '2027-01-01',
        vigenciaHasta: '2026-11-30',
        estado: 'vigente' as const,
      })),
    )

    // vendedorA (vendedor_interno) NO debe perder sus registros ni KPIs aunque existan > 200 globales
    const cartera = await obtenerCarteraVendedor(ctxVendedorA)
    expect(cartera.kpis.prospectosActivos).toBe(3)
    expect(cartera.kpis.cotizacionesVigentes).toBe(2)
    expect(cartera.kpis.montoCotizadoVigenteCentavos).toBe(60_000_000)
    expect(cartera.kpis.apartadosVigentes).toBe(1)
    expect(cartera.kpis.ventasActivasOLiquidadas).toBe(1)
    expect(cartera.kpis.tasaConversionPct).toBe(33)
    expect(cartera.prospectos).toHaveLength(3)
    expect(cartera.ventas).toHaveLength(2)

    // Busqueda en SQL antes de .limit() encuentra registros antiguos aunque haya 210 mas recientes
    const cotsBuscadas = await listarCotizaciones(ctxAdmin, { busqueda: 'Buscable Cartera' })
    expect(cotsBuscadas.some((c) => c.apellidoPaternoCliente === 'Buscable Cartera')).toBe(true)
    const prosBuscados = await listarProspectos(ctxAdmin, { busqueda: 'Buscable Cartera' })
    expect(prosBuscados.some((p) => p.nombre === 'Prospecto Buscable Cartera')).toBe(true)
  })

  it('4. (F-19) tras un traspaso, el estado de cuenta y su PDF ocultan al nuevo titular los ajustes y motivos previos y muestran solo el agregado pagado por titulares anteriores', async () => {
    const mod = operaciones as unknown as ModuloP6A
    expect(typeof mod.ensamblarDatosEstadoCuentaPdf).toBe('function')

    const admin = await crearStaffDePrueba(db, 'admin')
    const tInicial = new Date('2026-09-01T18:00:00Z')
    const tMora = new Date('2026-11-11T18:00:00Z')
    const tTraspaso = new Date('2026-11-11T18:10:00Z')
    const tPost = new Date('2026-11-11T18:20:00Z')

    const ctxAdminIni = contexto(db, admin, tInicial)
    const des = await crearDesarrolloDePrueba(db, admin, {
      clave: 'TRASP19',
      montoApartado: '2,000.00',
      engancheMinimo: '30,000.00',
      diasToleranciaDefault: 0,
      recargoTarifa: '500.00',
      recargoPeriodoDias: 30,
    })
    const lote = await crearLoteDePrueba(db, admin, des.id, { manzana: 'T', numero: '1', clave: 'T-1' })

    const cliAnterior = await crearCliente(ctxAdminIni, { nombre: 'Titular', apellidoPaterno: 'Anterior', email: 'anterior.f19@ruiz.test' })
    const cliNuevo = await crearCliente(ctxAdminIni, { nombre: 'Titular', apellidoPaterno: 'Nuevo', email: 'nuevo.f19@ruiz.test' })
    const uNuevo = await crearUsuarioDePrueba(db, 'Titular Nuevo')
    await db.update(esquema.clientes).set({ usuarioId: uNuevo }).where(eq(esquema.clientes.id, cliNuevo.id))

    const venta = await apartarLote(ctxAdminIni, { loteId: lote.id, clienteId: cliAnterior.id })
    await formalizarVenta(ctxAdminIni, {
      ventaId: venta.id,
      descuento: '10,000.00',
      descuentoMotivo: 'Convenio empleado fundador confidencial',
      enganche: '30,000.00',
      plazoMeses: 12,
      fechaPrimeraCuota: '2026-10-01',
    })

    // Titular anterior paga $30,000 y recibe una condonacion de recargo con motivo personal sensible
    await registrarPagoCaja(ctxAdminIni, {
      ventaId: venta.id,
      monto: '30,000.00',
      formaPago: 'transferencia',
      referenciaExterna: 'SPEI-PRIVADO-ANTERIOR',
    })
    const [m1] = await db
      .select()
      .from(esquema.cuotas)
      .where(and(eq(esquema.cuotas.ventaId, venta.id), eq(esquema.cuotas.tipo, 'mensualidad'), eq(esquema.cuotas.numero, 1)))
    await condonarRecargo(contexto(db, admin, tMora), {
      ventaId: venta.id,
      cuotaId: m1!.id,
      monto: '500.00',
      motivo: 'Condonación por pérdida de empleo titular A',
    })

    // Asegurar marca temporal del ajuste anterior al traspaso
    await db
      .update(esquema.ajustes)
      .set({ createdAt: tMora })
      .where(eq(esquema.ajustes.ventaId, venta.id))

    // Traspaso a Titular Nuevo
    const traspaso = await traspasarVenta(contexto(db, admin, tTraspaso), {
      ventaId: venta.id,
      clienteNuevoId: cliNuevo.id,
      notas: 'Cesión formal de derechos ante notario',
    })
    await db.update(esquema.traspasos).set({ createdAt: tTraspaso }).where(eq(esquema.traspasos.id, traspaso.id))

    // Titular Nuevo realiza un pago propio de $15,000
    await registrarPagoCaja(contexto(db, admin, tPost), {
      ventaId: venta.id,
      monto: '15,000.00',
      formaPago: 'transferencia',
      referenciaExterna: 'SPEI-NUEVO-TITULAR',
    })

    const ctxCliNuevo = contexto(db, { tipo: 'cliente', usuarioId: uNuevo, clienteId: cliNuevo.id }, tPost)
    const ecNuevo = await obtenerEstadoCuentaVenta(ctxCliNuevo, venta.id)
    expect(ecNuevo.ajustes).toHaveLength(0)
    expect(ecNuevo.venta.descuentoCentavos).toBe(1_000_000)
    expect(ecNuevo.venta.descuentoMotivo).toBeNull()
    expect(ecNuevo.pagos.map((p) => p.referenciaExterna)).toEqual(['SPEI-NUEVO-TITULAR'])

    const miVenta = await obtenerMiVentaPortal(ctxCliNuevo, venta.id)
    expect(miVenta.ajustes).toHaveLength(0)
    expect(miVenta.venta.descuentoMotivo).toBeNull()

    const datosPdfNuevo = await mod.ensamblarDatosEstadoCuentaPdf!(ctxCliNuevo, venta.id)
    expect(datosPdfNuevo.motivoDescuento).toBeNull()
    expect(datosPdfNuevo.ajustes).toHaveLength(0)
    expect(datosPdfNuevo.pagadoTitularesAnterioresCentavos).toBe(3_000_000)
    expect(datosPdfNuevo.pagos.map((p) => p.referenciaExterna)).toEqual(['SPEI-NUEVO-TITULAR'])

    const { pdf } = await generarEstadoCuentaVentaPdf(ctxCliNuevo, venta.id)
    expect(Buffer.from(pdf.subarray(0, 5)).toString('ascii')).toBe('%PDF-')
    const textoPdf = extraerTextoPdf(pdf)
    expect(textoPdf).not.toContain('empleo titular A')
    expect(textoPdf).not.toContain('empleado fundador confidencial')
    expect(textoPdf).not.toContain('SPEI-PRIVADO-ANTERIOR')
    expect(textoPdf).toContain('Pagado por titulares anteriores')
    expect(textoPdf).toContain('$30,000.00')

    // Staff conserva la visibilidad completa para auditoria
    const datosPdfAdmin = await mod.ensamblarDatosEstadoCuentaPdf!(contexto(db, admin, tPost), venta.id)
    expect(datosPdfAdmin.motivoDescuento).toBe('Convenio empleado fundador confidencial')
    expect(datosPdfAdmin.ajustes).toHaveLength(1)
    expect(datosPdfAdmin.pagos).toHaveLength(2)
  })
})
