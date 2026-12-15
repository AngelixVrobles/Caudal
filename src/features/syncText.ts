/** What a sync problem means for the person, in a sentence. */
export function syncErrorText(code: string | null): string {
  switch (code) {
    case null:
      return ''
    case 'bad_code':
      return 'El código tiene 20 letras y números, como ABCDE-12345-FGHJK-6789M. Revísalo.'
    case 'empty':
      return 'Ese código no tiene datos. Revisa que esté bien escrito y que tu otro dispositivo terminó de activar la sincronización.'
    case 'offline':
      return 'Sin conexión. Se sincroniza solo cuando vuelvas a tener internet.'
    case 'unreachable':
      return 'No pudimos llegar al servidor de sincronización. Lo intentaremos de nuevo en un momento.'
    case 'no_server':
      return 'Esta dirección no tiene servidor de sincronización.'
    case 'not_configured':
      return 'Falta conectar la base de datos de sincronización en Vercel.'
    case 'full':
      return 'Se llenó el espacio de sincronización de esta dirección.'
    case 'too_large':
      return 'Hay un mes con demasiados movimientos para sincronizarlo.'
    case 'damaged':
      return 'Algunos datos de la nube no se pudieron descifrar con tu código y se dejaron fuera.'
    case 'unsupported':
      return 'Este navegador no puede cifrar los datos. Actualízalo para sincronizar.'
    case 'gone':
      return 'La copia sincronizada se borró desde otro dispositivo. Este dispositivo conserva sus datos y dejó de sincronizar.'
    default:
      return 'El servidor de sincronización falló. Lo intentaremos de nuevo en un momento.'
  }
}

/** "hace un momento", "hace 5 min", "hace 2 h", or the date. */
export function agoText(at: number | null, now = Date.now()): string {
  if (at === null) return 'todavía no'
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 60) return 'hace un momento'
  if (s < 3600) return `hace ${Math.round(s / 60)} min`
  if (s < 86_400) return `hace ${Math.round(s / 3600)} h`
  return new Date(at).toLocaleDateString('es-DO', { day: 'numeric', month: 'short' })
}
