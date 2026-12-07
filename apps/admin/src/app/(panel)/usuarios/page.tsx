import { puede } from '@ruiz/auth'
import { listarStaff } from '@ruiz/operaciones'
import { EncabezadoSeccion, Entrada, Insignia, Seleccion, Tarjeta } from '@ruiz/ui'
import { notFound } from 'next/navigation'
import { cambiarRolStaffAccion, desactivarStaffAccion, reactivarStaffAccion, restablecer2faStaffAccion } from '@/acciones/staff'
import { FormularioAccion } from '@/componentes/formulario-accion'
import { contextoDe, requerirStaff } from '@/servidor/auth'
import { ETIQUETA_ROL } from '../layout'
import { FormularioAlta } from './formulario-alta'

export default async function PaginaUsuarios() {
  const { actor } = await requerirStaff()
  if (!puede(actor, 'administrar_usuarios')) notFound()
  const staff = await listarStaff(await contextoDe(actor)) // la operación vuelve a autorizar
  const activosCon2fa = staff.filter((p) => p.activo && p.dosFactores).length
  const pendientesODesactivados = staff.length - activosCon2fa

  return (
    <div className="grid gap-6">
      <EncabezadoSeccion
        etiqueta="Gobierno y control de acceso"
        titulo="Usuarios del personal"
        subtitulo="Gestión de cuentas internas por rol RBAC, verificación TOTP 2FA obligatoria y revocación inmediata de sesiones."
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Tarjeta interactiva className="animar-entrada escalon-1 rounded-none">
          <p className="text-xs font-medium text-tenue uppercase">Total personal</p>
          <p className="cifra mt-1.5 text-2xl font-bold">{staff.length}</p>
        </Tarjeta>
        <Tarjeta interactiva className="animar-entrada escalon-2 rounded-none">
          <p className="text-xs font-medium text-tenue uppercase">Activos con 2FA</p>
          <p className="cifra mt-1.5 text-2xl font-bold text-exito">{activosCon2fa}</p>
        </Tarjeta>
        <Tarjeta interactiva className="animar-entrada escalon-3 rounded-none">
          <p className="text-xs font-medium text-tenue uppercase">2FA pendiente / Desactivados</p>
          <p className="cifra mt-1.5 text-2xl font-bold text-aviso">{pendientesODesactivados}</p>
        </Tarjeta>
      </div>
      <Tarjeta className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Cuentas internas del personal ({staff.length})</caption>
          <thead className="border-b border-borde text-xs text-tenue uppercase">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Nombre</th>
              <th scope="col" className="px-4 py-3 font-medium">Correo</th>
              <th scope="col" className="px-4 py-3 font-medium">Rol</th>
              <th scope="col" className="px-4 py-3 font-medium">Estado</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {staff.map((p) => (
              <tr key={p.usuarioId} className="border-b border-borde last:border-0">
                <td className="px-4 py-3">{p.nombre}</td>
                <td className="px-4 py-3">{p.email}</td>
                <td className="px-4 py-3">{ETIQUETA_ROL[p.rol]}</td>
                <td className="px-4 py-3">
                  <span className="flex flex-wrap gap-1">
                    <Insignia tono={p.activo ? 'exito' : 'peligro'}>{p.activo ? 'Activo' : 'Desactivado'}</Insignia>
                    {p.activo && !p.dosFactores ? <Insignia>2FA pendiente</Insignia> : null}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  {p.usuarioId !== actor.usuarioId ? (
                    <div className="flex flex-wrap items-start justify-end gap-2">
                      {p.activo ? (
                        <details className="text-left">
                          <summary className="cursor-pointer rounded-control border border-borde px-2.5 py-1 text-xs font-medium text-texto hover:bg-superficie-tenue">
                            Cambiar rol
                          </summary>
                          <FormularioAccion accion={cambiarRolStaffAccion} textoBoton="Guardar rol" variante="secundario" className="mt-2 grid gap-2">
                            <input type="hidden" name="usuarioId" value={p.usuarioId} />
                            <Seleccion name="rol" defaultValue={p.rol} aria-label={`Rol de ${p.nombre}`} className="text-xs">
                              {Object.entries(ETIQUETA_ROL).map(([valor, etiqueta]) => (
                                <option key={valor} value={valor}>
                                  {etiqueta}
                                </option>
                              ))}
                            </Seleccion>
                            <Entrada name="motivo" required minLength={5} maxLength={300} placeholder="Motivo para bitácora" aria-label={`Motivo de cambio de rol para ${p.nombre}`} className="text-xs" />
                          </FormularioAccion>
                        </details>
                      ) : null}
                      {p.dosFactores ? (
                        <details className="text-left">
                          <summary className="cursor-pointer rounded-control border border-borde px-2.5 py-1 text-xs font-medium text-texto hover:bg-superficie-tenue">
                            Restablecer 2FA
                          </summary>
                          <FormularioAccion accion={restablecer2faStaffAccion} textoBoton="Confirmar reinicio 2FA" variante="secundario" className="mt-2 grid gap-2">
                            <input type="hidden" name="usuarioId" value={p.usuarioId} />
                            <Entrada name="motivo" required minLength={5} maxLength={300} placeholder="Motivo para bitácora" aria-label={`Motivo de reinicio 2FA para ${p.nombre}`} className="text-xs" />
                          </FormularioAccion>
                        </details>
                      ) : null}
                      {p.activo ? (
                        <details className="text-left">
                          <summary className="cursor-pointer rounded-control border border-peligro/50 px-2.5 py-1 text-xs font-medium text-peligro hover:bg-peligro/10">
                            Desactivar
                          </summary>
                          <FormularioAccion accion={desactivarStaffAccion} textoBoton="Confirmar desactivación" variante="peligro" className="mt-2 grid gap-2">
                            <input type="hidden" name="usuarioId" value={p.usuarioId} />
                            <Entrada name="motivo" required minLength={5} maxLength={300} placeholder="Motivo de la baja" aria-label="Motivo de la acción" className="text-xs" />
                          </FormularioAccion>
                        </details>
                      ) : (
                        <details className="text-left">
                          <summary className="cursor-pointer rounded-control border border-borde px-2.5 py-1 text-xs font-medium text-texto hover:bg-superficie-tenue">
                            Reactivar
                          </summary>
                          <FormularioAccion accion={reactivarStaffAccion} textoBoton="Confirmar reactivación" variante="secundario" className="mt-2 grid gap-2">
                            <input type="hidden" name="usuarioId" value={p.usuarioId} />
                            <input type="hidden" name="rol" value={p.rol} />
                            <Entrada name="motivo" required minLength={5} maxLength={300} placeholder="Motivo de reactivación" aria-label={`Motivo de reactivación para ${p.nombre}`} className="text-xs" />
                          </FormularioAccion>
                        </details>
                      )}
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Tarjeta>
      <Tarjeta>
        <h2 className="mb-4 font-semibold">Dar de alta</h2>
        <FormularioAlta roles={Object.entries(ETIQUETA_ROL)} />
      </Tarjeta>
    </div>
  )
}
