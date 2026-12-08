'use client'
import { IconoLupa, cn } from '@ruiz/ui'
import { useState } from 'react'

/**
 * Buscador de la portada. Filtra el catálogo inferior emitiendo `ruiz:filtrar-desarrollos`
 * (lo escucha `CatalogoDesarrollos`) y desplaza la vista hasta él.
 */
export function HeroBuscadorTya({ ubicaciones, tipos }: { ubicaciones: string[]; tipos: string[] }) {
  const [ubicacionSel, setUbicacionSel] = useState<string>('')
  const [tipoSel, setTipoSel] = useState<string>('')

  const aplicarFiltro = () => {
    window.dispatchEvent(
      new CustomEvent('ruiz:filtrar-desarrollos', { detail: { ubicacion: ubicacionSel, tipo: tipoSel } }),
    )
    document.getElementById('desarrollos')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const opciones = [{ valor: '', etiqueta: 'Todas' }, ...ubicaciones.map((u) => ({ valor: u, etiqueta: u }))]

  return (
    <form
      role="search"
      aria-label="Buscar desarrollos"
      onSubmit={(e) => {
        e.preventDefault()
        aplicarFiltro()
      }}
      className="glass-oscuro grid gap-4 rounded-tarjeta p-4 text-sobre-marca sm:p-5"
    >
      <fieldset className="grid gap-2.5">
        <legend className="mb-2.5 text-sm font-semibold">¿Dónde quieres invertir?</legend>
        <div className="flex flex-wrap gap-2">
          {opciones.map((o) => {
            const activa = ubicacionSel === o.valor
            return (
              <button
                key={o.etiqueta}
                type="button"
                aria-pressed={activa}
                onClick={() => setUbicacionSel(o.valor)}
                className={cn(
                  'boton-animado cursor-pointer rounded-pastilla border px-3.5 py-1.5 text-[13px] font-medium',
                  activa
                    ? 'border-acento bg-acento text-texto'
                    : 'border-sobre-marca/30 text-sobre-marca/90 hover:border-sobre-marca/70',
                )}
              >
                {o.etiqueta}
              </button>
            )
          })}
        </div>
      </fieldset>

      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="grid gap-1.5">
          <label htmlFor="hero-tipo-propiedad" className="text-xs font-medium text-sobre-marca/75">
            Tipo de propiedad
          </label>
          <select
            id="hero-tipo-propiedad"
            value={tipoSel}
            onChange={(e) => setTipoSel(e.target.value)}
            className="h-11 w-full cursor-pointer rounded-control border border-sobre-marca/25 bg-sobre-marca px-3.5 text-sm font-medium text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento"
          >
            <option value="">Todos los tipos</option>
            {tipos.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="boton-primario h-11 cursor-pointer px-6 text-sm">
          <IconoLupa className="size-4" />
          <span>Buscar</span>
        </button>
      </div>
    </form>
  )
}
