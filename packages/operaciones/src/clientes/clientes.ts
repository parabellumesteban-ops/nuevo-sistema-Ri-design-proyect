/**
 * @module @ruiz/operaciones/clientes
 * Gestión de clientes, beneficiarios e invitados: registro con cifrado AES-256-GCM
 * y blind-index HMAC para RFC/CURP, control de lectura de datos sensibles y alcance RBAC.
 */

import { type Actor, ErrorDePermiso, alcanceDe, autorizar } from '@ruiz/auth'
import { type Tx, esquema } from '@ruiz/db'
import { ErrorDeNegocio, normalizarClaveElector, normalizarCurp, normalizarRfc } from '@ruiz/dominio'
import { and, asc, eq, isNull, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { id, opcional, texto } from '../catalogo/esquemas'
import { restriccionDe } from '../catalogo/lotes'
import { type Contexto, idDelActor } from '../contexto'
import { controlarAccesoSensibleStaff } from '../privacidad/antifiltracion'
import { enTransaccion, registrarBitacora } from '../transaccion'

const { beneficiarios, clientes, invitacionesPortal, sesiones, usuarios } = esquema

type Cliente = typeof clientes.$inferSelect

const conversion = (fn: (v: string) => string) => (valor: string, ctx: z.RefinementCtx) => {
  try {
    return fn(valor)
  } catch (e) {
    ctx.addIssue({ code: 'custom', message: e instanceof Error ? e.message : 'Valor inválido.' })
    return z.NEVER
  }
}

const domicilio = z.strictObject({
  calle: opcional(texto(120)),
  numeroExterior: opcional(texto(20)),
  numeroInterior: opcional(texto(20)),
  colonia: opcional(texto(120)),
  municipio: opcional(texto(120)),
  estado: opcional(texto(60)),
  codigoPostal: opcional(z.string().trim().regex(/^\d{5}$/, 'El código postal lleva 5 dígitos.')),
})

const telefono = z
  .string()
  .trim()
  .regex(/^\+?[\d\s()-]{7,20}$/, 'El teléfono no es válido.')

const Campos = z.strictObject({
  nombre: texto(80).min(1, 'Captura el nombre.'),
  apellidoPaterno: texto(80).min(1, 'Captura el apellido paterno.'),
  apellidoMaterno: opcional(texto(80)),
  email: opcional(z.email().max(254).transform((e) => e.toLowerCase())),
  telefono: opcional(telefono),
  telefonoAlt: opcional(telefono),
  domicilio: domicilio.optional(),
  domicilioCobro: domicilio.optional(),
  estadoCivil: opcional(texto(40)),
  regimenMatrimonial: opcional(texto(60)),
  conyugeNombre: opcional(texto(160)),
  lugarNacimiento: opcional(texto(120)),
  // Restringidos. Vacío = "no cambiar" al editar (el formulario nunca los muestra).
  curp: opcional(z.string().max(30).transform(conversion(normalizarCurp))),
  rfc: opcional(z.string().max(30).transform(conversion(normalizarRfc))),
  claveElector: opcional(z.string().max(30).transform(conversion(normalizarClaveElector))),
})

type Datos = z.infer<typeof Campos>

const esVendedor = (actor: Actor) => actor.tipo === 'staff' && (actor.rol === 'vendedor' || actor.rol === 'vendedor_externo')

/** Solo cifra lo que llegó: lo ausente no toca lo guardado. */
function restringidos(ctx: Contexto, d: Datos) {
  return {
    ...(d.curp ? { curpCifrado: ctx.cifrado.cifrar(d.curp), curpIndice: ctx.cifrado.indice(d.curp) } : {}),
    ...(d.rfc ? { rfcCifrado: ctx.cifrado.cifrar(d.rfc), rfcIndice: ctx.cifrado.indice(d.rfc) } : {}),
    ...(d.claveElector ? { claveElectorCifrada: ctx.cifrado.cifrar(d.claveElector) } : {}),
  }
}

function confidenciales(d: Datos) {
  const vacio = (dom: Datos['domicilio']) => (dom && Object.values(dom).some((v) => v !== null) ? dom : null)
  return {
    nombre: d.nombre,
    apellidoPaterno: d.apellidoPaterno,
    apellidoMaterno: d.apellidoMaterno,
    email: d.email,
    telefono: d.telefono,
    telefonoAlt: d.telefonoAlt,
    domicilio: vacio(d.domicilio),
    domicilioCobro: vacio(d.domicilioCobro),
    estadoCivil: d.estadoCivil,
    regimenMatrimonial: d.regimenMatrimonial,
    conyugeNombre: d.conyugeNombre,
    lugarNacimiento: d.lugarNacimiento,
  }
}

async function conMensajesDeUnicidad<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    const restriccion = restriccionDe(e)
    if (restriccion === 'clientes_email_unico') throw new ErrorDeNegocio('email_en_uso', 'Ya existe un cliente activo con ese correo.')
    if (restriccion === 'clientes_curp_unica') throw new ErrorDeNegocio('curp_en_uso', 'Ya existe un cliente con esa CURP.')
    throw e
  }
}

/** Lo que sale de las operaciones: nunca texto cifrado ni índices, solo si el dato existe. */
export interface ClienteExpediente extends Omit<Cliente, 'curpCifrado' | 'curpIndice' | 'rfcCifrado' | 'rfcIndice' | 'claveElectorCifrada'> {
  tieneCurp: boolean
  tieneRfc: boolean
  tieneClaveElector: boolean
}

function expediente(c: Cliente): ClienteExpediente {
  const { curpCifrado, curpIndice: _c, rfcCifrado, rfcIndice: _r, claveElectorCifrada, ...resto } = c
  return { ...resto, tieneCurp: curpCifrado !== null, tieneRfc: rfcCifrado !== null, tieneClaveElector: claveElectorCifrada !== null }
}

/** Crea un nuevo cliente cifrando identificaciones fiscales/oficiales e indexando RFC/CURP vía HMAC. */
export async function crearCliente(ctx: Contexto, entrada: unknown): Promise<ClienteExpediente> {
  const datos = Campos.parse(entrada)
  // Crear siempre produce un registro "propio": basta con tener la capacidad en algún alcance.
  if (alcanceDe(ctx.actor, 'editar_clientes') === 'ninguno') throw new ErrorDePermiso('editar_clientes')

  return conMensajesDeUnicidad(() =>
    enTransaccion(ctx, async (tx) => {
      const [creado] = await tx
        .insert(clientes)
        .values({
          ...confidenciales(datos),
          ...restringidos(ctx, datos),
          vendedorUsuarioId: esVendedor(ctx.actor) ? idDelActor(ctx.actor) : null,
          createdBy: idDelActor(ctx.actor),
          createdAt: ctx.ahora,
          updatedAt: ctx.ahora,
        })
        .returning()
      return expediente(creado!)
    }),
  )
}

/** Carga el cliente y exige la capacidad sobre ÉL (alcance "propios" incluido). */
export async function cargarClienteAutorizado(ctx: Contexto, db: Tx | Contexto['db'], clienteId: number, capacidad: Parameters<typeof autorizar>[1]): Promise<Cliente> {
  const [cliente] = await db.select().from(clientes).where(eq(clientes.id, clienteId))
  // Mismo error exista o no: quien no puede verlo no averigua si existe.
  if (!cliente) {
    if (alcanceDe(ctx.actor, capacidad) !== 'todos') throw new ErrorDePermiso(capacidad)
    throw new ErrorDeNegocio('cliente_no_encontrado', 'El cliente no existe.')
  }
  autorizar(ctx.actor, capacidad, { propietarioUsuarioId: cliente.vendedorUsuarioId })
  return cliente
}

/** Actualiza un expediente de cliente no anonimizado validando alcance RBAC y re-sincronizando índices. */
export async function editarCliente(ctx: Contexto, entrada: unknown): Promise<ClienteExpediente> {
  const datos = Campos.extend({ id }).parse(entrada)

  return conMensajesDeUnicidad(() =>
    enTransaccion(ctx, async (tx) => {
      const actual = await cargarClienteAutorizado(ctx, tx, datos.id, 'editar_clientes')
      await tx.execute(sql`SELECT 1 FROM ${clientes} WHERE ${clientes.id} = ${actual.id} FOR UPDATE`)
      const [bloqueado] = await tx.select().from(clientes).where(eq(clientes.id, actual.id))
      if (!bloqueado || bloqueado.estado === 'anonimizado') {
        throw new ErrorDeNegocio('cliente_anonimizado', 'Este expediente fue anonimizado y ya no se puede editar.')
      }

      const emailNuevo = datos.email ?? null
      const emailCambio = emailNuevo !== (bloqueado.email ?? null)
      // F-10: el correo que captura el personal es dato de contacto. Si el cliente ya tiene cuenta en
      // el portal, NO se copia a su correo de acceso (eso permitiría tomar la cuenta con "recuperar
      // contraseña"). La cuenta anterior se suspende y se desliga; el acceso se recupera solo con una
      // invitación nueva al correo nuevo, que emite quien tiene `invitar_cliente_portal`.
      const desligarCuenta = emailCambio && bloqueado.usuarioId !== null

      const [actualizado] = await tx
        .update(clientes)
        .set({ ...confidenciales(datos), ...restringidos(ctx, datos), ...(desligarCuenta ? { usuarioId: null } : {}), updatedAt: ctx.ahora })
        .where(eq(clientes.id, datos.id))
        .returning()

      if (emailCambio) {
        await tx
          .update(invitacionesPortal)
          .set({ revocadaAt: ctx.ahora })
          .where(and(eq(invitacionesPortal.clienteId, bloqueado.id), isNull(invitacionesPortal.usadaAt), isNull(invitacionesPortal.revocadaAt)))

        if (bloqueado.usuarioId) {
          await tx.delete(sesiones).where(eq(sesiones.userId, bloqueado.usuarioId))
          if (emailNuevo) {
            const [otraCuenta] = await tx
              .select({ id: usuarios.id })
              .from(usuarios)
              .where(and(sql`lower(${usuarios.email}) = ${emailNuevo.toLowerCase()}`, ne(usuarios.id, bloqueado.usuarioId)))
              .limit(1)
            if (otraCuenta) {
              throw new ErrorDeNegocio('email_en_uso', 'Ya existe un cliente activo con ese correo.')
            }
          }
          // Correo de acceso imposible de recibir y único por cuenta (usuarios.email es UNIQUE).
          await tx
            .update(usuarios)
            .set({
              email: `sin-correo-c${bloqueado.id}-${bloqueado.usuarioId}@suspendido.invalid`.toLowerCase(),
              updatedAt: ctx.ahora,
            })
            .where(eq(usuarios.id, bloqueado.usuarioId))
          await registrarBitacora(tx, ctx, {
            accion: 'cambio_email_revocacion_sesion',
            tabla: 'clientes',
            registroId: bloqueado.id,
            detalle: { usuarioId: bloqueado.usuarioId, cuentaPortalDesligada: true },
          })
        }
      }

      return expediente(actualizado!)
    }),
  )
}

export interface BeneficiarioDeCliente {
  nombre: string
  parentesco: string | null
  porcentaje: string
}

export async function obtenerCliente(ctx: Contexto, entrada: unknown): Promise<ClienteExpediente & { beneficiarios: BeneficiarioDeCliente[] }> {
  const cliente = await cargarClienteAutorizado(ctx, ctx.db, id.parse(entrada), 'ver_clientes')
  const lista = await ctx.db
    .select({ nombre: beneficiarios.nombre, parentesco: beneficiarios.parentesco, porcentaje: beneficiarios.porcentaje })
    .from(beneficiarios)
    .where(eq(beneficiarios.clienteId, cliente.id))
    .orderBy(asc(beneficiarios.id))
  return { ...expediente(cliente), beneficiarios: lista }
}

export interface ClienteEnLista {
  id: number
  nombreCompleto: string
  telefono: string | null
  email: string | null
  estado: Cliente['estado']
  vendedorUsuarioId: string | null
}

const EntradaListar = z
  .strictObject({
    busqueda: opcional(texto(80)),
    vendedorUsuarioId: opcional(texto(120)),
    soloActivos: z.boolean().optional(),
    limite: z.coerce.number().int().min(1).max(200).optional(),
  })
  .default({ busqueda: null, vendedorUsuarioId: null })

const EntradaListarClientesPaginado = z.strictObject({
  busqueda: opcional(texto(80)),
  vendedorUsuarioId: opcional(texto(120)),
  soloActivos: z.boolean().optional(),
  pagina: z.coerce.number().int().min(1).max(10_000).optional(),
  porPagina: z.coerce.number().int().min(10).max(200).optional(),
})

export interface ClientesPaginados {
  clientes: ClienteEnLista[]
  total: number
  conCorreo: number
  conTelefono: number
  pagina: number
  porPagina: number
  totalPaginas: number
}

/** Lista paginada de clientes con agregados exactos en SQL (`COUNT ... FILTER`, F-18). */
export async function listarClientesPaginado(ctx: Contexto, entrada?: unknown): Promise<ClientesPaginados> {
  const f = EntradaListarClientesPaginado.parse(entrada ?? {})
  const alcance = alcanceDe(ctx.actor, 'ver_clientes')
  if (alcance === 'ninguno') throw new ErrorDePermiso('ver_clientes')

  const pagina = f.pagina ?? 1
  const porPagina = f.porPagina ?? 50
  const offset = (pagina - 1) * porPagina
  const vendedorEfectivo = alcance === 'propios' ? (idDelActor(ctx.actor) ?? '') : (f.vendedorUsuarioId ?? null)
  const patron = f.busqueda ? `%${f.busqueda.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
  const nombreCompleto = sql<string>`concat_ws(' ', ${clientes.nombre}, ${clientes.apellidoPaterno}, ${clientes.apellidoMaterno})`

  const condicion = and(
    vendedorEfectivo ? eq(clientes.vendedorUsuarioId, vendedorEfectivo) : undefined,
    f.soloActivos ? eq(clientes.estado, 'activo') : undefined,
    patron ? or(sql`${nombreCompleto} ILIKE ${patron}`, sql`${clientes.email} ILIKE ${patron}`, sql`${clientes.telefono} ILIKE ${patron}`) : undefined,
  )

  const [contFilas, filas] = await Promise.all([
    ctx.db
      .select({
        total: sql<number>`count(*)::int`,
        conCorreo: sql<number>`count(*) FILTER (WHERE ${clientes.email} IS NOT NULL)::int`,
        conTelefono: sql<number>`count(*) FILTER (WHERE ${clientes.telefono} IS NOT NULL)::int`,
      })
      .from(clientes)
      .where(condicion),
    ctx.db
      .select({
        id: clientes.id,
        nombreCompleto,
        telefono: clientes.telefono,
        email: clientes.email,
        estado: clientes.estado,
        vendedorUsuarioId: clientes.vendedorUsuarioId,
      })
      .from(clientes)
      .where(condicion)
      .orderBy(asc(clientes.apellidoPaterno), asc(clientes.apellidoMaterno), asc(clientes.nombre))
      .limit(porPagina)
      .offset(offset),
  ])

  const total = Number(contFilas[0]?.total ?? 0)
  return {
    clientes: filas,
    total,
    conCorreo: Number(contFilas[0]?.conCorreo ?? 0),
    conTelefono: Number(contFilas[0]?.conTelefono ?? 0),
    pagina,
    porPagina,
    totalPaginas: Math.max(1, Math.ceil(total / porPagina)),
  }
}

/** Con alcance "propios", el filtro va EN LA CONSULTA: lo ajeno ni siquiera sale de la base. */
export async function listarClientes(ctx: Contexto, entrada?: unknown): Promise<ClienteEnLista[]> {
  const f = EntradaListar.parse(entrada ?? {})
  const alcance = alcanceDe(ctx.actor, 'ver_clientes')
  if (alcance === 'ninguno') throw new ErrorDePermiso('ver_clientes')

  const vendedorEfectivo = alcance === 'propios' ? (idDelActor(ctx.actor) ?? '') : (f.vendedorUsuarioId ?? null)
  const patron = f.busqueda ? `%${f.busqueda.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
  const nombreCompleto = sql<string>`concat_ws(' ', ${clientes.nombre}, ${clientes.apellidoPaterno}, ${clientes.apellidoMaterno})`
  return ctx.db
    .select({
      id: clientes.id,
      nombreCompleto,
      telefono: clientes.telefono,
      email: clientes.email,
      estado: clientes.estado,
      vendedorUsuarioId: clientes.vendedorUsuarioId,
    })
    .from(clientes)
    .where(
      and(
        vendedorEfectivo ? eq(clientes.vendedorUsuarioId, vendedorEfectivo) : undefined,
        f.soloActivos ? eq(clientes.estado, 'activo') : undefined,
        patron ? or(sql`${nombreCompleto} ILIKE ${patron}`, sql`${clientes.email} ILIKE ${patron}`, sql`${clientes.telefono} ILIKE ${patron}`) : undefined,
      ),
    )
    .orderBy(asc(clientes.apellidoPaterno), asc(clientes.apellidoMaterno), asc(clientes.nombre))
    .limit(f.limite ?? 200)
}

export interface DatosSensibles {
  curp: string | null
  rfc: string | null
  claveElector: string | null
}

/**
 * Descifra CURP, RFC y clave de elector. Cada lectura queda en la bitácora como
 * `lectura_sensible` (quién, cuándo, de quién), en la misma transacción.
 */
export async function verDatosSensibles(ctx: Contexto, entrada: unknown): Promise<DatosSensibles> {
  const datos = z.strictObject({ clienteId: id }).parse(entrada)
  if (alcanceDe(ctx.actor, 'ver_datos_sensibles') === 'ninguno') throw new ErrorDePermiso('ver_datos_sensibles')
  await controlarAccesoSensibleStaff(ctx, {
    categoria: 'pii_expediente',
    recurso: 'clientes',
    detalle: { operacion: 'verDatosSensibles', clienteId: datos.clienteId },
  })

  return enTransaccion(ctx, async (tx) => {
    const cliente = await cargarClienteAutorizado(ctx, tx, datos.clienteId, 'ver_datos_sensibles')
    await registrarBitacora(tx, ctx, { accion: 'lectura_sensible', tabla: 'clientes', registroId: cliente.id })
    const abrir = (cifrado: string | null) => (cifrado ? ctx.cifrado.descifrar(cifrado) : null)
    return { curp: abrir(cliente.curpCifrado), rfc: abrir(cliente.rfcCifrado), claveElector: abrir(cliente.claveElectorCifrada) }
  })
}

const EntradaBeneficiarios = z.strictObject({
  clienteId: id,
  beneficiarios: z
    .array(
      z.strictObject({
        nombre: texto(160).min(1, 'Captura el nombre del beneficiario.'),
        parentesco: opcional(texto(60)),
        porcentaje: z.coerce.number().gt(0, 'El porcentaje debe ser mayor que cero.').max(100).multipleOf(0.01),
      }),
    )
    .max(10),
})

/** Reemplaza la lista completa de beneficiarios. Los porcentajes no pueden sumar más de 100. */
export async function guardarBeneficiarios(ctx: Contexto, entrada: unknown): Promise<BeneficiarioDeCliente[]> {
  const datos = EntradaBeneficiarios.parse(entrada)
  const total = datos.beneficiarios.reduce((s, b) => s + Math.round(b.porcentaje * 100), 0)
  if (total > 10_000) throw new ErrorDeNegocio('porcentajes_exceden', 'Los porcentajes de los beneficiarios suman más de 100.')

  return enTransaccion(ctx, async (tx) => {
    const cliente = await cargarClienteAutorizado(ctx, tx, datos.clienteId, 'editar_clientes')
    if (cliente.estado === 'anonimizado') throw new ErrorDeNegocio('cliente_anonimizado', 'Este expediente fue anonimizado y ya no admite beneficiarios.')
    await tx.execute(sql`SELECT 1 FROM ${clientes} WHERE ${clientes.id} = ${cliente.id} FOR UPDATE`)
    await tx.delete(beneficiarios).where(eq(beneficiarios.clienteId, cliente.id))
    if (datos.beneficiarios.length === 0) return []
    return tx
      .insert(beneficiarios)
      .values(datos.beneficiarios.map((b) => ({ clienteId: cliente.id, nombre: b.nombre, parentesco: b.parentesco, porcentaje: b.porcentaje.toFixed(2), createdAt: ctx.ahora })))
      .returning({ nombre: beneficiarios.nombre, parentesco: beneficiarios.parentesco, porcentaje: beneficiarios.porcentaje })
  })
}
