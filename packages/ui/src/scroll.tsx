'use client'

/**
 * @module @ruiz/ui/scroll
 * Contenedores de animación y revelación progresiva al scroll mediante `IntersectionObserver`,
 * basados exclusivamente en clases CSS para respetar CSP estricta.
 */

import { type ReactNode, useEffect, useRef, useState } from 'react'
import { cn } from './cn'

export type DireccionScroll = 'abajo' | 'arriba' | 'izquierda' | 'derecha'

/**
 * Contenedor de revelación al hacer scroll (`IntersectionObserver`), una sola vez por elemento.
 *
 * Solo oculta lo que arranca fuera del primer pliegue (el usuario nunca ve el "salto"); al entrar,
 * sube 18 px con una curva de salida fuerte. No se vuelve a esconder al regresar: el contenido ya
 * leído no debe moverse. Expone `data-estado` para que los hijos coreografíen su propia entrada
 * (p. ej. `.paso-recorrido`, `.trazo-recorrido`). Sin estilos inline, compatible con CSP estricta.
 */
export function RevelarScroll({
  children,
  direccion = 'abajo',
  retardo = 0,
  className,
  como: Etiqueta = 'div',
  id,
}: {
  children: ReactNode
  direccion?: DireccionScroll
  retardo?: 0 | 100 | 200 | 300
  className?: string
  como?: 'div' | 'section' | 'ol' | 'ul' | 'article'
  id?: string
}) {
  const ref = useRef<HTMLElement>(null)
  const [estado, setEstado] = useState<'visible' | 'oculto'>('visible')

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return
    setEstado('oculto')

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setEstado('visible')
          observer.disconnect()
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <Etiqueta
      ref={ref as never}
      id={id}
      data-estado={estado}
      data-direccion={direccion}
      data-retardo={retardo}
      className={cn('revelar', className)}
    >
      {children}
    </Etiqueta>
  )
}

/**
 * Progreso de lectura de la página. Usa CSS scroll-driven animations (`animation-timeline`), sin
 * listeners de scroll ni renders de React; en navegadores sin soporte simplemente no se muestra.
 */
export function ProgresoScroll({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('progreso-lectura pointer-events-none h-0.5 w-full bg-acento', className)} />
}
