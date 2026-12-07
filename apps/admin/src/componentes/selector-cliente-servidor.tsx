'use client'

/**
 * @module admin/componentes/selector-cliente-servidor
 * Selector de clientes con búsqueda remota en servidor (`F-18`), evitando depender
 * exclusivamente de un `<select>` truncado a los primeros 200 registros.
 */

import { Entrada, Seleccion } from '@ruiz/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type ClienteSelector, buscarClientesSelectorAccion } from '@/acciones/clientes'

export function SelectorClienteServidor({
  id,
  name,
  clientesIniciales,
  excluirClienteId,
  requerido = false,
  valorControlado,
  textoVacio,
  mostrarDetalleCorreo = false,
  onSeleccionar,
}: {
  id: string
  name?: string
  clientesIniciales: ClienteSelector[]
  excluirClienteId?: number
  requerido?: boolean
  valorControlado?: string
  textoVacio: string
  mostrarDetalleCorreo?: boolean
  onSeleccionar?: (cliente: ClienteSelector | null) => void
}) {
  const [consulta, setConsulta] = useState('')
  const [buscando, setBuscando] = useState(false)
  const [valorLocal, setValorLocal] = useState('')
  const [remotos, setRemotos] = useState<ClienteSelector[] | null>(null)
  const [seleccionRecordada, setSeleccionRecordada] = useState<ClienteSelector | null>(null)
  const peticionSeq = useRef(0)

  const valorActual = valorControlado !== undefined ? valorControlado : valorLocal

  useEffect(() => {
    const q = consulta.trim()
    if (!q) {
      setRemotos(null)
      setBuscando(false)
      return
    }
    const seq = ++peticionSeq.current
    setBuscando(true)
    const timer = setTimeout(() => {
      void buscarClientesSelectorAccion(q)
        .then((lista) => {
          if (peticionSeq.current === seq) setRemotos(lista)
        })
        .catch(() => {
          if (peticionSeq.current === seq) setRemotos([])
        })
        .finally(() => {
          if (peticionSeq.current === seq) setBuscando(false)
        })
    }, 250)
    return () => clearTimeout(timer)
  }, [consulta])

  const opciones = useMemo(() => {
    const base = (remotos ?? clientesIniciales).filter((c) => c.id !== excluirClienteId)
    if (seleccionRecordada && seleccionRecordada.id !== excluirClienteId && String(seleccionRecordada.id) === valorActual) {
      if (!base.some((c) => c.id === seleccionRecordada.id)) {
        return [seleccionRecordada, ...base]
      }
    }
    return base
  }, [remotos, clientesIniciales, excluirClienteId, seleccionRecordada, valorActual])

  function manejarCambio(nuevoId: string) {
    if (valorControlado === undefined) setValorLocal(nuevoId)
    const elegido = opciones.find((c) => String(c.id) === nuevoId) ?? null
    setSeleccionRecordada(elegido)
    onSeleccionar?.(elegido)
  }

  return (
    <div className="grid gap-1.5">
      <Entrada
        type="search"
        value={consulta}
        onChange={(e) => setConsulta(e.target.value)}
        placeholder="Buscar cliente por nombre, correo o teléfono…"
        aria-label="Filtrar clientes en servidor"
        maxLength={80}
      />
      <Seleccion id={id} name={name} required={requerido} value={valorActual} onChange={(e) => manejarCambio(e.target.value)}>
        <option value="" disabled={requerido}>
          {textoVacio}
        </option>
        {opciones.map((c) => (
          <option key={c.id} value={c.id}>
            {mostrarDetalleCorreo ? `${c.nombreCompleto} (${c.email ?? `#${c.id}`})` : c.nombreCompleto}
          </option>
        ))}
      </Seleccion>
      {buscando ? <span className="text-[11px] text-tenue">Buscando en servidor…</span> : null}
    </div>
  )
}
