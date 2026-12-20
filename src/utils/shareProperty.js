const PUBLIC_SITE_URL = 'https://nexusdomo360.com';

export function buildPropertySharePayload(propiedad) {
  const cleanSlug = String(propiedad?.slug || '').replace(/^\/+|\/+$/g, '');
  const url = cleanSlug ? `${PUBLIC_SITE_URL}/${cleanSlug}/` : `${PUBLIC_SITE_URL}/`;
  const title = `${propiedad?.titulo || 'Propiedad en Venta'} | Nexus Tour 360°`;

  const lines = [`🏡 *${propiedad?.titulo || 'Propiedad en Venta'}*`];
  if (propiedad?.ubicacion) {
    lines.push(`📍 ${propiedad.ubicacion}`);
  }

  const specs = [
    propiedad?.area ? `📐 Área: ${propiedad.area}` : null,
    propiedad?.precio ? `💰 Precio: ${propiedad.precio}` : null
  ].filter(Boolean);

  if (specs.length > 0) {
    lines.push(specs.join(' | '));
  }

  lines.push('🔄 Entra al enlace para recorrerlo en 360° con vistas aéreas y ver su ubicación exacta:');

  const text = lines.join('\n');
  const clipboardText = `${text}\n${url}`;

  return { title, text, url, clipboardText };
}

export async function shareProperty(propiedad) {
  if (!propiedad) return 'cancelled';

  const { title, text, url, clipboardText } = buildPropertySharePayload(propiedad);

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }

  try {
    await navigator.clipboard.writeText(clipboardText);
    return 'copied';
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = clipboardText;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
    return 'copied';
  }
}
