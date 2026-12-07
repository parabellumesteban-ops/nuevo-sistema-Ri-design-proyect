import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { esquema } from '@ruiz/db'
import * as dominio from '@ruiz/dominio'
import { ErrorDeNegocio, type FechaISO, calcularPlanDeVenta } from '@ruiz/dominio'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import * as operaciones from '../src'
import {
  apartarLote,
  asignarRolStaff,
  crearAlmacenamientoLocal,
  crearCliente,
  desactivarStaff,
  formalizarVenta,
  restablecer2faStaff,
  subirDocumento,
} from '../src'
import {
  AHORA,
  contexto,
  crearDesarrolloDePrueba,
  crearLoteDePrueba,
  crearStaffDePrueba,
  usarBase,
} from './apoyo'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

interface ModuloOperacionesP6B {
  obtenerDatosPrecargaCliente?: (
    ctx: ReturnType<typeof contexto>,
    entrada: { prospectoId?: number | null; ticketId?: number | null },
  ) => Promise<{
    nombre: string
    email: string
    telefono: string | null
    loteId: number | null
    prospectoId: number | null
    ticketId: number | null
  } | null>
  obtenerUltimoReporteIntegridad?: (
    ctx: ReturnType<typeof contexto>,
    alm: ReturnType<typeof crearAlmacenamientoLocal>,
    opciones?: { ejecutarSiNoExiste?: boolean },
  ) => Promise<{ reporte: { ok: boolean }; ejecutadoAt: string; desdeCache: boolean }>
  ejecutarYGuardarAuditoriaIntegridad?: (
    ctx: ReturnType<typeof contexto>,
    alm: ReturnType<typeof crearAlmacenamientoLocal>,
    opciones?: { registrarEnBitacora?: boolean },
  ) => Promise<{ reporte: { ok: boolean }; ejecutadoAt: string }>
  extraerErroresZodPorCampo?: (e: unknown) => Record<string, string>
  capturarRechazoRedAccion?: <E extends { ok?: boolean; mensaje?: string }>(fn: () => Promise<E>) => Promise<E>
}

interface ModuloDominioP6B {
  simularPlanDirectoPortal?: (p: {
    precioCentavos: number
    apartadoCentavos: number
    engancheMinimoCentavos?: number
    pctEnganche: number
    plazoMeses: number
    acreditarApartado: boolean
  }) => {
    engancheTotalCentavos: number
    apartadoAplicadoCentavos: number
    complementoEngancheCentavos: number
    saldoFinanciadoCentavos: number
    mensualidadBaseCentavos: number
    ultimaMensualidadCentavos: number
    totalInteresCentavos: number
    desembolsoTotalCentavos: number
    filas: { mes: number; cuotaCentavos: number; capitalCentavos: number; interesCentavos: number; saldoCentavos: number }[]
  }
}

describe('P6-B — Sin PII en URLs (M-20), cache /integridad (M-36), Zod/red (M-37/M-39), hash formalizar (M-38), staff (M-40) y simulador 0% (M-41)', () => {
  const { db } = usarBase()

  it('1. (M-20) obtenerDatosPrecargaCliente precarga desde prospectoId o ticketId en servidor y las vistas /prospectos y /soporte no envian PII en query params', async () => {
    const mod = operaciones as unknown as ModuloOperacionesP6B
    expect(typeof mod.obtenerDatosPrecargaCliente).toBe('function')

    const admin = await crearStaffDePrueba(db, 'admin')
    const ctxAdmin = contexto(db, admin, AHORA)
    const des = await crearDesarrolloDePrueba(db, admin, { clave: 'P20' })
    const lote = await crearLoteDePrueba(db, admin, des.id, { manzana: 'P', numero: '1', clave: 'P-1' })

    const [pros] = await db
      .insert(esquema.prospectos)
      .values({
        nombre: 'Elena Prospecto Privada',
        email: 'elena.privada@ruiz.test',
        telefono: '33 8877 6655',
        etapa: 'nuevo',
        loteInteresId: lote.id,
        asignadoA: admin.usuarioId,
      })
      .returning()

    const [ticket] = await db
      .insert(esquema.ticketsSoporte)
      .values({
        nombre: 'Carlos Ticket Privado',
        email: 'carlos.ticket@ruiz.test',
        asunto: 'Solicitud lote',
        categoria: 'lote',
        loteId: lote.id,
      })
      .returning()
    await db.insert(esquema.mensajesSoporte).values({
      ticketId: ticket!.id,
      autorTipo: 'visitante',
      autorNombre: 'Carlos Ticket Privado',
      cuerpo: 'Hola, deseo apartar el lote. Teléfono: 33 4455 6677',
    })

    const desdePros = await mod.obtenerDatosPrecargaCliente!(ctxAdmin, { prospectoId: pros!.id })
    expect(desdePros).toEqual({
      nombre: 'Elena Prospecto Privada',
      email: 'elena.privada@ruiz.test',
      telefono: '33 8877 6655',
      loteId: lote.id,
      prospectoId: pros!.id,
      ticketId: null,
    })

    const desdeTicket = await mod.obtenerDatosPrecargaCliente!(ctxAdmin, { ticketId: ticket!.id })
    expect(desdeTicket).toEqual({
      nombre: 'Carlos Ticket Privado',
      email: 'carlos.ticket@ruiz.test',
      telefono: '33 4455 6677',
      loteId: lote.id,
      prospectoId: null,
      ticketId: ticket!.id,
    })

    // Verificacion estatica: los enlaces en /prospectos y /soporte no meten nombre/email/telefono en query string
    const prosPage = await readFile(path.join(RAIZ, 'apps/admin/src/app/(panel)/prospectos/page.tsx'), 'utf8')
    const sopPage = await readFile(path.join(RAIZ, 'apps/admin/src/app/(panel)/soporte/page.tsx'), 'utf8')
    expect(prosPage).not.toContain('nombre: p.nombre')
    expect(prosPage).not.toContain('email: p.email')
    expect(prosPage).not.toContain('telefono: p.telefono')
    expect(sopPage).not.toContain('nombre: tk.nombre')
    expect(sopPage).not.toContain('email: tk.email')
  })

  it('2. (M-36) obtenerUltimoReporteIntegridad reutiliza el ultimo reporte guardado en job_runs sin volver a descifrar PII ni leer almacenamiento', async () => {
    const mod = operaciones as unknown as ModuloOperacionesP6B
    expect(typeof mod.obtenerUltimoReporteIntegridad).toBe('function')
    expect(typeof mod.ejecutarYGuardarAuditoriaIntegridad).toBe('function')

    const dirTmp = await mkdtemp(path.join(os.tmpdir(), 'ruiz-m36-'))
    try {
      const admin = await crearStaffDePrueba(db, 'admin')
      const ctxAdmin = contexto(db, admin, AHORA)
      const alm = crearAlmacenamientoLocal(dirTmp, 'secreto-pruebas-m36-32-caracteres')

      const cli = await crearCliente(ctxAdmin, {
        nombre: 'Sofía',
        apellidoPaterno: 'Integridad',
        curp: 'SOIN900101HJCRZN04',
      })
      await subirDocumento(
        ctxAdmin,
        alm,
        { entidad: 'cliente', entidadId: cli.id, tipo: 'identificacion', nombreOriginal: 'ine-m36.pdf' },
        new Uint8Array(Buffer.from('%PDF-1.4\n%%EOF\n', 'ascii')),
        ['application/pdf'],
      )

      // 1a visita: no hay reporte guardado -> ejecuta y guarda en job_runs
      const primero = await mod.obtenerUltimoReporteIntegridad!(ctxAdmin, alm)
      expect(primero.desdeCache).toBe(false)
      expect(primero.reporte.ok).toBe(true)

      // 2a visita: lee de job_runs SIN descifrar PII ni leer disco
      const ctxTrampa = {
        ...ctxAdmin,
        cifrado: {
          ...ctxAdmin.cifrado,
          descifrar: () => {
            throw new Error('NO_DEBIO_DESCIFRAR_PII')
          },
        },
      }
      const almTrampa = {
        ...alm,
        leer: async () => {
          throw new Error('NO_DEBIO_LEER_STORAGE')
        },
      }
      const segundo = await mod.obtenerUltimoReporteIntegridad!(ctxTrampa, almTrampa)
      expect(segundo.desdeCache).toBe(true)
      expect(segundo.reporte.ok).toBe(true)

      // Ejecucion manual con bitacora
      const manual = await mod.ejecutarYGuardarAuditoriaIntegridad!(ctxAdmin, alm, { registrarEnBitacora: true })
      expect(manual.reporte.ok).toBe(true)
      const bitacora = await db.select().from(esquema.auditLog).where(eq(esquema.auditLog.accion, 'auditoria_integridad'))
      expect(bitacora.length).toBeGreaterThanOrEqual(1)
    } finally {
      await rm(dirTmp, { recursive: true, force: true })
    }
  })

  it('3. (M-37 y M-39) extraerErroresZodPorCampo conserva mensajes en espanol por campo y capturarRechazoRedAccion atrapa fallos de red sin tragarse NEXT_REDIRECT', async () => {
    const mod = operaciones as unknown as ModuloOperacionesP6B
    expect(typeof mod.extraerErroresZodPorCampo).toBe('function')
    expect(typeof mod.capturarRechazoRedAccion).toBe('function')

    const admin = await crearStaffDePrueba(db, 'admin')
    let errorCapturado: unknown
    try {
      await crearCliente(contexto(db, admin, AHORA), {
        nombre: 'Test',
        apellidoPaterno: 'Zod',
        curp: 'no-es-una-curp',
        domicilio: { codigoPostal: '12' },
      })
    } catch (e) {
      errorCapturado = e
    }
    const porCampo = mod.extraerErroresZodPorCampo!(errorCapturado)
    expect(porCampo.curp).toMatch(/CURP/i)
    expect(porCampo['domicilio.codigoPostal']).toContain('5 dígitos')

    // Rechazo de red -> devuelve EstadoForm amigable
    const falloRed = await mod.capturarRechazoRedAccion!<{ ok?: boolean; mensaje?: string }>(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(falloRed.ok).toBe(false)
    expect(falloRed.mensaje).toMatch(/conectar con el servidor/i)

    // NEXT_REDIRECT debe relanzarse intacto
    const redirectErr = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/ventas/1;303;' })
    await expect(
      mod.capturarRechazoRedAccion!(async () => {
        throw redirectErr
      }),
    ).rejects.toBe(redirectErr)
  })

  it('4. (M-38) formalizarVenta exige que el hash de terminos confirmados coincida con la vista previa calculada', async () => {
    const admin = await crearStaffDePrueba(db, 'admin')
    const ctxAdmin = contexto(db, admin, AHORA)
    const des = await crearDesarrolloDePrueba(db, admin, { clave: 'M38', engancheMinimo: '20,000.00' })
    const lote = await crearLoteDePrueba(db, admin, des.id, { manzana: 'F', numero: '1', clave: 'F-1' })
    const cli = await crearCliente(ctxAdmin, { nombre: 'Luis', apellidoPaterno: 'Formalizar' })
    const venta = await apartarLote(ctxAdmin, { loteId: lote.id, clienteId: cli.id })

    const previa = (await formalizarVenta(ctxAdmin, {
      ventaId: venta.id,
      enganche: '30,000.00',
      plazoMeses: 12,
      fechaPrimeraCuota: '2027-01-15',
      soloVistaPrevia: true,
    })) as { hashTerminos?: string }
    expect(typeof previa.hashTerminos).toBe('string')
    expect(previa.hashTerminos!.length).toBeGreaterThanOrEqual(8)

    // Sin hash cuando se exige -> rechaza
    await expect(
      formalizarVenta(ctxAdmin, {
        ventaId: venta.id,
        enganche: '30,000.00',
        plazoMeses: 12,
        fechaPrimeraCuota: '2027-01-15',
        exigirHashVistaPrevia: true,
      }),
    ).rejects.toThrow(ErrorDeNegocio)

    // Con hash de la vista previa anterior pero cambiando enganche -> rechaza
    await expect(
      formalizarVenta(ctxAdmin, {
        ventaId: venta.id,
        enganche: '35,000.00',
        plazoMeses: 12,
        fechaPrimeraCuota: '2027-01-15',
        exigirHashVistaPrevia: true,
        hashTerminosPrevisualizados: previa.hashTerminos,
      }),
    ).rejects.toThrow(ErrorDeNegocio)

    // Con hash exacto de los mismos terminos -> formaliza
    const ok = await formalizarVenta(ctxAdmin, {
      ventaId: venta.id,
      enganche: '30,000.00',
      plazoMeses: 12,
      fechaPrimeraCuota: '2027-01-15',
      exigirHashVistaPrevia: true,
      hashTerminosPrevisualizados: previa.hashTerminos,
    })
    expect(ok.venta?.formalizadaAt).not.toBeNull()
  })

  it('5. (M-40) acciones de staff exigen motivo cuando exigirMotivo=true, lo registran en audit_log y las Server Actions devuelven EstadoForm', async () => {
    const admin = await crearStaffDePrueba(db, 'admin')
    const caja = await crearStaffDePrueba(db, 'cobranza_caja')
    const ctxAdmin = contexto(db, admin, AHORA)

    await expect(
      desactivarStaff(ctxAdmin, { usuarioId: caja.usuarioId, exigirMotivo: true, motivo: '' }),
    ).rejects.toThrow(ErrorDeNegocio)
    await expect(
      restablecer2faStaff(ctxAdmin, { usuarioId: caja.usuarioId, exigirMotivo: true, motivo: 'abc' }),
    ).rejects.toThrow(ErrorDeNegocio)
    await expect(
      asignarRolStaff(ctxAdmin, { usuarioId: caja.usuarioId, rol: 'vendedor', exigirMotivo: true }),
    ).rejects.toThrow(ErrorDeNegocio)

    await restablecer2faStaff(ctxAdmin, {
      usuarioId: caja.usuarioId,
      exigirMotivo: true,
      motivo: 'Cambio de telefono corporativo',
    })
    await asignarRolStaff(ctxAdmin, {
      usuarioId: caja.usuarioId,
      rol: 'vendedor',
      exigirMotivo: true,
      motivo: 'Cambio de area comercial',
    })
    await desactivarStaff(ctxAdmin, {
      usuarioId: caja.usuarioId,
      exigirMotivo: true,
      motivo: 'Baja por cierre de contrato laboral',
    })

    const logsBaja = await db.select().from(esquema.auditLog).where(eq(esquema.auditLog.accion, 'desactivar_staff'))
    expect(logsBaja.some((l) => JSON.stringify(l.despues).includes('Baja por cierre de contrato laboral'))).toBe(true)

    const staffAcciones = await readFile(path.join(RAIZ, 'apps/admin/src/acciones/staff.ts'), 'utf8')
    expect(staffAcciones).toMatch(/desactivarStaffAccion\([^)]*\):\s*Promise<EstadoForm>/)
    expect(staffAcciones).toMatch(/restablecer2faStaffAccion\([^)]*\):\s*Promise<EstadoForm>/)
    expect(staffAcciones).toMatch(/reactivarStaffAccion\([^)]*\):\s*Promise<EstadoForm>/)
  })

  it('6. (M-41 / D8) simularPlanDirectoPortal usa calcularPlanDeVenta a 0% sin interes y el simulador publico elimina tasas de interes', async () => {
    const dom = dominio as unknown as ModuloDominioP6B
    expect(typeof dom.simularPlanDirectoPortal).toBe('function')

    const sim = dom.simularPlanDirectoPortal!({
      precioCentavos: 35_000_000,
      apartadoCentavos: 200_000,
      engancheMinimoCentavos: 3_000_000,
      pctEnganche: 15,
      plazoMeses: 36,
      acreditarApartado: true,
    })
    expect(sim.totalInteresCentavos).toBe(0)
    expect(sim.engancheTotalCentavos + sim.saldoFinanciadoCentavos).toBe(35_000_000)
    expect(sim.filas.reduce((s, f) => s + f.cuotaCentavos, 0)).toBe(sim.saldoFinanciadoCentavos)

    const planDominio = calcularPlanDeVenta({
      precioLista: 35_000_000,
      descuento: 0,
      enganche: sim.engancheTotalCentavos,
      apartado: sim.apartadoAplicadoCentavos,
      engancheMinimo: 3_000_000,
      plazoMeses: 36,
      fechaPrimeraCuota: '2027-01-01' as FechaISO,
      tasaInteres: 0,
    })
    expect(sim.mensualidadBaseCentavos).toBe(planDominio.mensualidades[0]!.montoCentavos)
    expect(sim.ultimaMensualidadCentavos).toBe(planDominio.mensualidades.at(-1)!.montoCentavos)

    const simSrc = await readFile(path.join(RAIZ, 'apps/portal/src/componentes/simulador-financiamiento.tsx'), 'utf8')
    expect(simSrc).toContain('simularPlanDirectoPortal')
    expect(simSrc).not.toContain('TASAS_ANUALES')
    expect(simSrc).not.toContain('sim_tasa_custom')
    expect(simSrc).not.toContain('Math.pow')
  })
})
