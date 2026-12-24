import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import sharp from 'sharp'
import { propiedades } from '../src/data/propiedadesData.js'
import { buyerFaqs } from '../src/data/buyerFaqs.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(__dirname, '../dist')
const publicDir = path.resolve(__dirname, '../public')
const ogDir = path.join(distDir, 'og')
const indexHtmlPath = path.join(distDir, 'index.html')
const SITE_URL = 'https://nexusdomo360.com'
const OG_VERSION = '2'
const DEFAULT_HOME_PORTADA = '/tour/joyacollasuyo/1796163048110_DJI_20261201105134_0015_D.webp'

if (!fs.existsSync(indexHtmlPath)) {
  console.error('Error: dist/index.html no existe. Ejecuta vite build primero.')
  process.exit(1)
}

const baseHtml = fs.readFileSync(indexHtmlPath, 'utf-8')
const propiedadesActivas = propiedades.filter((p) => !p.ocultar)

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function toAbsoluteImage(imgPath) {
  if (!imgPath) return `${SITE_URL}/og/home.jpg`
  if (imgPath.startsWith('http')) return imgPath
  return `${SITE_URL}${imgPath.startsWith('/') ? '' : '/'}${imgPath}`
}

function toSeoImageUrl(slug) {
  return `${SITE_URL}/og/${slug || 'home'}.jpg`
}

function parsePriceInfo(precioStr = '') {
  const raw = String(precioStr).trim()
  const isUSD = raw.includes('$') || /usd|dol/i.test(raw)
  const currency = isUSD ? 'USD' : 'PEN'
  const numeric = Number(raw.replace(/[^0-9.]/g, '')) || 0
  return { numeric, currency, raw }
}

function parseCoordinates(mapsLink = '') {
  const match = String(mapsLink).match(/q=(-?\d+\.\d+),(-?\d+\.\d+)/)
  if (!match) return null
  return {
    latitude: Number(match[1]),
    longitude: Number(match[2])
  }
}

function buildPropertySeoTitle(prop) {
  if (prop.tituloSeo) return prop.tituloSeo
  const tieneJuliaca = /juliaca/i.test(prop.titulo)
  const sufijoCiudad = tieneJuliaca ? '' : ' en Juliaca'
  const precioTxt = prop.precio ? ` (${prop.precio})` : ''
  return `${prop.titulo}${sufijoCiudad}${precioTxt} | Nexus Tour 360°`
}

function renderShell(innerMainHtml) {
  return `
      <div style="background:#f8fafc;color:#0f172a;font-family:system-ui,-apple-system,sans-serif;max-width:960px;margin:0 auto;padding:5rem 1.5rem 3rem;line-height:1.6;">
        <header style="margin-bottom:1.5rem;border-bottom:1px solid #e2e8f0;padding-bottom:1rem;">
          <nav aria-label="Navegación principal">
            <a href="${SITE_URL}/">Inicio</a> |
            <a href="${SITE_URL}/propiedades/">Propiedades en Venta</a> |
            <a href="${SITE_URL}/servicios-360/">Servicios Tour 360°</a> |
            <a href="${SITE_URL}/vende-tu-propiedad/">Vende tu Propiedad</a> |
            <a href="${SITE_URL}/contacto/">Contacto</a>
          </nav>
        </header>
        <main>
          ${innerMainHtml}
        </main>
        <footer style="margin-top:2.5rem;border-top:1px solid #e2e8f0;padding-top:1rem;font-size:0.9rem;color:#475569;">
          <p><strong>Nexus Tour 360°</strong> — Venta de terrenos, lotes en preventa y casas en Juliaca, San Román y Puno, Perú. Atención y consultas por WhatsApp al +51 951 300 535.</p>
        </footer>
      </div>`
}

function renderPropertyCardHtml(prop, idx = 1) {
  const propUrl = `${SITE_URL}/${prop.slug}/`
  const imgUrl = toSeoImageUrl(prop.slug)
  const altText = `${prop.titulo} - ${prop.ubicacion || 'Juliaca, San Román, Puno'}`
  const loadingAttr = idx === 0 ? 'eager' : 'lazy'
  return `
            <article style="margin-bottom:1.5rem;padding:1rem;border:1px solid #e2e8f0;border-radius:0.75rem;background:#ffffff;">
              <a href="${propUrl}">
                <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(altText)}" width="1200" height="630" style="max-width:100%;height:auto;border-radius:0.5rem;margin-bottom:0.75rem;" loading="${loadingAttr}" />
              </a>
              <h3><a href="${propUrl}">${escapeHtml(prop.titulo)}</a></h3>
              <p>
                <strong>Tipo:</strong> ${escapeHtml(prop.tipo || 'Inmueble')} |
                <strong>Ubicación:</strong> ${escapeHtml(prop.ubicacion || 'Juliaca, Puno')} |
                <strong>Área:</strong> ${escapeHtml(prop.area || 'Consultar')} |
                <strong>Precio:</strong> ${escapeHtml(prop.precio || 'Consultar')}
              </p>
              <p>${escapeHtml(prop.descripcionCorta || prop.descripcionCompleta?.slice(0, 200) || '')}</p>
              <p><a href="${propUrl}">Ver recorrido virtual 360°, ubicación en mapa y detalles de ${escapeHtml(prop.titulo)}</a></p>
            </article>`
}

function buildItemListSchema(listUrl, listName) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: listName,
    url: listUrl,
    numberOfItems: propiedadesActivas.length,
    itemListElement: propiedadesActivas.map((prop, index) => {
      const { numeric, currency } = parsePriceInfo(prop.precio)
      return {
        '@type': 'ListItem',
        position: index + 1,
        url: `${SITE_URL}/${prop.slug}/`,
        name: prop.titulo,
        item: {
          '@type': 'RealEstateListing',
          name: prop.titulo,
          url: `${SITE_URL}/${prop.slug}/`,
          image: toSeoImageUrl(prop.slug),
          description: prop.descripcionCorta || prop.titulo,
          ...(numeric > 0
            ? {
                offers: {
                  '@type': 'Offer',
                  price: numeric,
                  priceCurrency: currency,
                  availability: 'https://schema.org/InStock',
                  url: `${SITE_URL}/${prop.slug}/`
                }
              }
            : {})
        }
      }
    })
  }
}

function buildFaqSchema(faqs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer
      }
    }))
  }
}

function buildPropertyDetailSchema(prop) {
  const propUrl = `${SITE_URL}/${prop.slug}/`
  const { numeric, currency } = parsePriceInfo(prop.precio)
  const coords = parseCoordinates(prop.mapsLink)

  const listing = {
    '@type': 'RealEstateListing',
    '@id': `${propUrl}#listing`,
    name: prop.titulo,
    url: propUrl,
    image: [toSeoImageUrl(prop.slug)],
    description: prop.descripcionCorta || prop.descripcionCompleta || prop.titulo,
    ...(numeric > 0
      ? {
          offers: {
            '@type': 'Offer',
            price: numeric,
            priceCurrency: currency,
            availability: 'https://schema.org/InStock',
            url: propUrl,
            seller: {
              '@type': 'RealEstateAgent',
              name: 'Nexus Tour 360°',
              url: `${SITE_URL}/`,
              telephone: '+51951300535'
            }
          }
        }
      : {}),
    contentLocation: {
      '@type': 'Place',
      name: prop.ubicacion || 'Juliaca, Puno',
      address: {
        '@type': 'PostalAddress',
        streetAddress: prop.direccion || prop.urbanizacion || '',
        addressLocality: 'Juliaca',
        addressRegion: 'Puno',
        addressCountry: 'PE'
      },
      ...(coords
        ? {
            geo: {
              '@type': 'GeoCoordinates',
              latitude: coords.latitude,
              longitude: coords.longitude
            }
          }
        : {})
    }
  }

  const breadcrumb = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Inicio',
        item: `${SITE_URL}/`
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Propiedades en Juliaca',
        item: `${SITE_URL}/propiedades/`
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: prop.titulo,
        item: propUrl
      }
    ]
  }

  return {
    '@context': 'https://schema.org',
    '@graph': [listing, breadcrumb]
  }
}

function renderFaqSectionHtml(faqs) {
  return `
          <section style="margin-top:2rem;">
            <h2>Preguntas Frecuentes sobre Terrenos y Casas en Venta en Juliaca</h2>
            ${faqs
              .map(
                (f) => `
            <div style="margin-bottom:1rem;">
              <h3>${escapeHtml(f.question)}</h3>
              <p>${escapeHtml(f.answer)}</p>
            </div>`
              )
              .join('')}
          </section>`
}

function buildHomeBodyHtml() {
  const cardsHtml = propiedadesActivas.map(renderPropertyCardHtml).join('\n')
  return renderShell(`
          <h1>Propiedades, Terrenos, Lotes y Casas en Venta en Juliaca, San Román con Tour 360°</h1>
          <p>Bienvenido a <strong>Nexus Tour 360°</strong>, el portal inmobiliario interactivo de <strong>Juliaca, San Román y Puno</strong>. Recorre propiedades, lotizaciones, lotes en venta y preventa, terrenos urbanos, casas comerciales y departamentos desde tu celular o PC con recorridos virtuales 360°, vuelos de dron y revisión transparente de documentos en <strong>SUNARP</strong> y Escritura Pública Notarial.</p>

          <section style="margin-top:2rem;">
            <h2>Propiedades, Lotizaciones, Lotes y Casas en Venta en Juliaca, San Román</h2>
            ${cardsHtml}
            <p><a href="${SITE_URL}/propiedades/">Explorar todo el catálogo de propiedades, lotizaciones, terrenos y casas en Juliaca, San Román y Puno</a></p>
          </section>

          <section style="margin-top:2rem;">
            <h2>Zonas de Cobertura Inmobiliaria en Juliaca y San Román</h2>
            <p>Contamos con lotes, lotizaciones, terrenos y casas verificadas en los sectores de mayor demanda y valorización de Juliaca y San Román: <strong>Alto Rinconada</strong> (Colegio de Ingenieros), <strong>Urb. Taparachi</strong>, <strong>Sector La Capilla</strong>, <strong>Sector Collasuyo</strong>, <strong>Autopista Salida a Puno</strong> (Residencial Nueva España), <strong>Salida a Cusco</strong> (Habilitación Urbana San Luis) y <strong>Urb. Canto Rey - Chullunquiani</strong>.</p>
          </section>

          <section style="margin-top:2rem;">
            <h2>¿Deseas vender tu terreno o digitalizar tu proyecto inmobiliario en 360°?</h2>
            <ul>
              <li><a href="${SITE_URL}/vende-tu-propiedad/">Vende tu terreno o casa en Juliaca con producción 360° y dron</a></li>
              <li><a href="${SITE_URL}/servicios-360/">Servicios de recorridos virtuales 360°, lotizaciones interactivas 3D y páginas web</a></li>
              <li><a href="${SITE_URL}/contacto/">Contactar con un asesor inmobiliario en Juliaca</a></li>
            </ul>
          </section>
          ${renderFaqSectionHtml(buyerFaqs)}`)
}

function buildCatalogoBodyHtml() {
  const cardsHtml = propiedadesActivas.map(renderPropertyCardHtml).join('\n')
  return renderShell(`
          <h1>Propiedades en Venta en Juliaca, San Román: Terrenos, Lotes, Lotizaciones y Casas</h1>
          <p>Explora nuestra cartera actualizada de propiedades e inmuebles en venta en Juliaca, San Román y Puno: lotizaciones y habilitaciones urbanas, lotes económicos y en preventa, terrenos solares, casas comerciales y departamentos. Todas las propiedades incluyen recorrido virtual 360° interactivo, ubicación exacta en Google Maps y detalle transparente de servicios y documentación legal.</p>
          <section style="margin-top:1.5rem;">
            <h2>Listado de Lotizaciones, Lotes, Terrenos y Casas Verificadas (${propiedadesActivas.length} opciones activas)</h2>
            ${cardsHtml}
          </section>
          ${renderFaqSectionHtml(buyerFaqs)}`)
}

function buildPropertyBodyHtml(prop) {
  const paragraphs = String(prop.descripcionCompleta || prop.descripcionCorta || '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('\n            ')

  const beneficiosHtml = Array.isArray(prop.beneficios) && prop.beneficios.length > 0
    ? `
          <section style="margin-top:1.5rem;">
            <h2>Beneficios y Características Destacadas</h2>
            <ul>
              ${prop.beneficios.map((b) => `<li>${escapeHtml(b)}</li>`).join('\n              ')}
            </ul>
          </section>`
    : ''

  return renderShell(`
          <p><a href="${SITE_URL}/propiedades/">← Volver al catálogo de propiedades en Juliaca</a></p>
          <article>
            <h1>${escapeHtml(prop.titulo)}</h1>
            <p><strong>Categoría:</strong> ${escapeHtml(prop.tipo || 'Propiedad en venta')} | <strong>Precio:</strong> ${escapeHtml(prop.precio || 'Consultar')} | <strong>Área:</strong> ${escapeHtml(prop.area || 'Consultar')}</p>
            <ul>
              <li><strong>Ubicación:</strong> ${escapeHtml(prop.ubicacion || 'Juliaca, Puno')}</li>
              ${prop.direccion ? `<li><strong>Dirección:</strong> ${escapeHtml(prop.direccion)}</li>` : ''}
              ${prop.referencia ? `<li><strong>Referencia:</strong> ${escapeHtml(prop.referencia)}</li>` : ''}
              ${prop.medidas ? `<li><strong>Medidas perimétricas:</strong> ${escapeHtml(prop.medidas)}</li>` : ''}
              <li><strong>Tour Virtual 360°:</strong> Disponible en esta página</li>
            </ul>
            <img src="${escapeHtml(toSeoImageUrl(prop.slug))}" alt="${escapeHtml(prop.titulo)} - ${escapeHtml(prop.ubicacion || 'Juliaca, San Román')}" width="1200" height="630" style="max-width:100%;height:auto;border-radius:0.75rem;margin:1rem 0;" loading="eager" />
            <section style="margin-top:1.5rem;">
              <h2>Descripción Completa del Inmueble</h2>
              ${paragraphs}
            </section>
            ${beneficiosHtml}
            <section style="margin-top:1.5rem;">
              <h2>Solicitar Información o Agendar Visita</h2>
              <p>¿Te interesa <strong>${escapeHtml(prop.titulo)}</strong>? Comunícate con Nexus Tour 360° al WhatsApp +51 951 300 535 o visita nuestra página de <a href="${SITE_URL}/contacto/">Contacto</a>.</p>
            </section>
          </article>`)
}

function injectSeoIntoHtml(htmlTemplate, {
  title,
  description,
  canonicalUrl,
  imageUrl,
  ogType = 'website',
  bodyHtml,
  extraSchemas = []
}) {
  const safeTitle = escapeHtml(title)
  const safeDesc = escapeHtml(description)
  const safeCanonical = escapeHtml(canonicalUrl)
  const safeImg = escapeHtml(imageUrl)

  let out = htmlTemplate
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${safeTitle}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${safeDesc}" />`)
    .replace(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${safeCanonical}" />`)
    .replace(/<meta property="og:type" content="[^"]*" \/>/, `<meta property="og:type" content="${ogType}" />`)
    .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${safeCanonical}" />`)
    .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${safeTitle}" />`)
    .replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${safeDesc}" />`)
    .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${safeImg}" />`)
    .replace(/<meta property="og:image:secure_url" content="[^"]*" \/>/, `<meta property="og:image:secure_url" content="${safeImg}" />`)
    .replace(/<meta property="og:image:alt" content="[^"]*" \/>/, `<meta property="og:image:alt" content="${safeTitle}" />`)
    .replace(/<meta name="twitter:url" content="[^"]*" \/>/, `<meta name="twitter:url" content="${safeCanonical}" />`)
    .replace(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${safeTitle}" />`)
    .replace(/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${safeDesc}" />`)
    .replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${safeImg}" />`)

  if (extraSchemas.length > 0) {
    const scriptsBlock = extraSchemas
      .map((schemaObj) => `<script type="application/ld+json">\n${JSON.stringify(schemaObj, null, 2)}\n</script>`)
      .join('\n    ')
    out = out.replace('<!-- SEO_SCHEMA_EXTRA -->', scriptsBlock)
  } else {
    out = out.replace('<!-- SEO_SCHEMA_EXTRA -->', '')
  }

  if (bodyHtml) {
    out = out.replace(
      /<!-- SEO_ROOT_START -->[\s\S]*?<!-- SEO_ROOT_END -->/,
      `<!-- SEO_ROOT_START -->${bodyHtml}\n    <!-- SEO_ROOT_END -->`
    )
  }

  return out
}

// Generador automático de imágenes Open Graph (1200x630 JPG < 240 KB) compatibles al 100% con WhatsApp y Redes
if (!fs.existsSync(ogDir)) {
  fs.mkdirSync(ogDir, { recursive: true })
}

async function generateOgJpg(sourceRelPath, outputSlug) {
  const cleanRel = String(sourceRelPath || DEFAULT_HOME_PORTADA).replace(/^\/+/, '')
  const inputFile = path.join(publicDir, cleanRel)
  const fallbackFile = path.join(publicDir, DEFAULT_HOME_PORTADA.replace(/^\/+/, ''))
  const finalInput = fs.existsSync(inputFile) ? inputFile : fallbackFile

  if (!fs.existsSync(finalInput)) {
    return toAbsoluteImage(sourceRelPath)
  }

  const outFile = path.join(ogDir, `${outputSlug}.jpg`)
  const qualities = [78, 68, 58, 48]
  let finalBytes = 0

  for (const quality of qualities) {
    const buffer = await sharp(finalInput)
      .resize(1200, 630, { fit: 'cover', position: 'centre' })
      .jpeg({ quality, progressive: true, mozjpeg: true })
      .toBuffer()

    finalBytes = buffer.length
    if (buffer.length <= 240 * 1024 || quality === qualities[qualities.length - 1]) {
      fs.writeFileSync(outFile, buffer)
      break
    }
  }

  console.log(`  🖼 OG WhatsApp: dist/og/${outputSlug}.jpg (${Math.round(finalBytes / 1024)} KB)`)
  return `${SITE_URL}/og/${outputSlug}.jpg?v=${OG_VERSION}`
}

console.log('🖼 Generando miniaturas JPG optimizadas (1200x630 < 240 KB) para WhatsApp y Redes...')
const homeOgUrl = await generateOgJpg(DEFAULT_HOME_PORTADA, 'home')

// 1. Enriquecer la portada principal dist/index.html
const homeHtml = injectSeoIntoHtml(baseHtml, {
  title: 'Propiedades, Terrenos, Lotes y Casas en Venta en Juliaca, San Román | Nexus Tour 360°',
  description: 'Compra propiedades, terrenos, lotizaciones, lotes en venta y preventa, casas y departamentos en Juliaca, San Román y Puno con recorridos virtuales 360°, dron y documentos verificados en SUNARP.',
  canonicalUrl: `${SITE_URL}/`,
  imageUrl: homeOgUrl,
  bodyHtml: buildHomeBodyHtml(),
  extraSchemas: [
    buildItemListSchema(`${SITE_URL}/`, 'Propiedades, Lotizaciones, Lotes, Terrenos y Casas en Venta en Juliaca, San Román'),
    buildFaqSchema(buyerFaqs)
  ]
})
fs.writeFileSync(indexHtmlPath, homeHtml, 'utf-8')
console.log('  ✓ Enriquecido: dist/index.html (Portada con catálogo HTML + Schema ItemList y FAQ)')

// 2. Rutas estáticas principales a pre-generar
const routes = [
  {
    path: 'propiedades',
    title: 'Propiedades en Venta en Juliaca, San Román: Terrenos, Lotes, Lotizaciones y Casas | Nexus Tour 360°',
    description: 'Explora propiedades e inmuebles en venta en Juliaca, San Román y Puno: lotizaciones, lotes económicos y en preventa, terrenos solares, casas y departamentos con tour virtual 360°.',
    image: DEFAULT_HOME_PORTADA,
    bodyHtml: buildCatalogoBodyHtml(),
    extraSchemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: 'Propiedades en Venta en Juliaca, San Román: Terrenos, Lotes, Lotizaciones y Casas',
        url: `${SITE_URL}/propiedades/`,
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: toSeoImageUrl('propiedades'),
          width: 1200,
          height: 630
        }
      },
      buildItemListSchema(`${SITE_URL}/propiedades/`, 'Catálogo de Propiedades, Lotizaciones, Lotes, Terrenos y Casas en Juliaca, San Román'),
      buildFaqSchema(buyerFaqs)
    ],
    priority: '0.95',
    changefreq: 'daily'
  },
  {
    path: 'servicios-360',
    title: 'Servicios de Recorridos Virtuales 360°, Dron y Webs en Juliaca y Puno | Nexus Tour 360°',
    description: 'Digitalización 360° interactiva, lotizaciones 3D con estado en tiempo real, vuelos de dron y desarrollo web para inmobiliarias y empresas en Juliaca y el sur del Perú.',
    bodyHtml: renderShell(`
          <h1>Servicios de Recorridos Virtuales 360°, Vuelos de Dron y Desarrollo Web en Juliaca y Puno</h1>
          <p>En <strong>Nexus Tour 360°</strong> ayudamos a lotizadoras, constructoras, inmobiliarias, clínicas, colegios y comercios en Juliaca y el sur del Perú a mostrar sus proyectos de forma inmersiva las 24 horas del día.</p>
          <ul>
            <li><strong>Lotizaciones Interactivas 360° / 3D:</strong> Mapeo de manzanas y lotes sobre fotografías aéreas 360° con colores de disponibilidad en vivo (disponible, reservado, vendido).</li>
            <li><strong>Tours Virtuales 360° para Inmuebles y Negocios:</strong> Recorridos de alta definición compatibles con celulares, PC y gafas VR.</li>
            <li><strong>Producción Aérea con Dron y Páginas Web:</strong> Portales rápidos optimizados para captar clientes directos por WhatsApp.</li>
          </ul>
          <p><a href="${SITE_URL}/contacto/">Solicitar cotización de producción 360°</a></p>`),
    priority: '0.90',
    changefreq: 'weekly'
  },
  {
    path: 'vende-tu-propiedad',
    title: 'Vende tu Terreno o Casa en Juliaca con Tour 360° y Dron | Nexus Tour 360°',
    description: 'Promocionamos y vendemos tu terreno, lote o casa en Juliaca y Puno con recorridos virtuales 360°, tomas con dron y filtro de compradores reales.',
    bodyHtml: renderShell(`
          <h1>Vende tu Terreno, Lote o Casa en Juliaca más Rápido con Tecnología 360°</h1>
          <p>Destaca tu inmueble frente a los anuncios tradicionales. En <strong>Nexus Tour 360°</strong> producimos el recorrido virtual 360°, fotografías aéreas con dron, ficha técnica con ubicación y difusión en redes sociales para conectar tu propiedad en Juliaca con compradores listos para invertir.</p>
          <ul>
            <li>Revisión documental previa (SUNARP o Escritura Pública Notarial).</li>
            <li>Producción audiovisual con cámara 360° y dron profesional.</li>
            <li>Filtro de interesados reales antes de coordinar visitas presenciales.</li>
          </ul>
          <p><a href="${SITE_URL}/contacto/">Registrar mi propiedad para la venta</a></p>`),
    priority: '0.90',
    changefreq: 'weekly'
  },
  {
    path: 'contacto',
    title: 'Contacto y Asesoría Inmobiliaria en Juliaca | Nexus Tour 360°',
    description: 'Comunícate con Nexus Tour 360° en Juliaca para agendar visitas a terrenos y casas en venta, publicar tu propiedad o cotizar recorridos virtuales 360°.',
    bodyHtml: renderShell(`
          <h1>Contactar con Nexus Tour 360° en Juliaca</h1>
          <p>¿Deseas agendar una visita a una propiedad, consultar documentación legal o cotizar un recorrido virtual 360° para tu proyecto inmobiliario en Juliaca o Puno?</p>
          <ul>
            <li><strong>Teléfono / WhatsApp:</strong> +51 951 300 535</li>
            <li><strong>Área de atención:</strong> Juliaca, San Román y Puno, Perú</li>
            <li><strong>Catálogo en línea:</strong> <a href="${SITE_URL}/propiedades/">Ver propiedades disponibles</a></li>
          </ul>`),
    priority: '0.80',
    changefreq: 'monthly'
  },
  {
    path: 'bio',
    title: 'Nexus Tour 360° | Enlaces Oficiales, Catálogo de Terrenos y Redes',
    description: 'Accede al catálogo oficial de terrenos y casas en venta en Juliaca, recorridos virtuales 360° y contacto directo por WhatsApp con Nexus Tour 360°.',
    bodyHtml: renderShell(`
          <h1>Nexus Tour 360° — Enlaces Oficiales y Catálogo Inmobiliario en Juliaca</h1>
          <p>Accede rápidamente a nuestros terrenos en venta, lotizaciones en preventa, servicios de tours virtuales 360° y atención directa por WhatsApp.</p>
          <ul>
            <li><a href="${SITE_URL}/propiedades/">Ver catálogo de terrenos y casas en Juliaca</a></li>
            <li><a href="${SITE_URL}/vende-tu-propiedad/">Vender mi propiedad con Tour 360°</a></li>
            <li><a href="${SITE_URL}/servicios-360/">Servicios 360° para empresas y lotizadoras</a></li>
          </ul>`),
    priority: '0.80',
    changefreq: 'weekly'
  }
]

// 3. Agregar cada propiedad activa como página estática rica en SEO
propiedadesActivas.forEach((prop) => {
  routes.push({
    path: prop.slug,
    title: buildPropertySeoTitle(prop),
    description:
      prop.descripcionCorta ||
      prop.descripcionCompleta?.slice(0, 155) ||
      `Propiedad en venta en ${prop.ubicacion || 'Juliaca'} con recorrido virtual 360°.`,
    image: prop.portada,
    ogType: 'article',
    bodyHtml: buildPropertyBodyHtml(prop),
    extraSchemas: [buildPropertyDetailSchema(prop)],
    priority: '0.90',
    changefreq: 'weekly'
  })
})

console.log(`🚀 Generando ${routes.length} subpáginas HTML estáticas con contenido completo para Google...`)

for (const route of routes) {
  const routeDir = path.join(distDir, route.path)
  if (!fs.existsSync(routeDir)) {
    fs.mkdirSync(routeDir, { recursive: true })
  }

  const ogImageUrl = route.image
    ? await generateOgJpg(route.image, route.path)
    : homeOgUrl

  const customHtml = injectSeoIntoHtml(baseHtml, {
    title: route.title,
    description: route.description,
    canonicalUrl: `${SITE_URL}/${route.path}/`,
    imageUrl: ogImageUrl,
    ogType: route.ogType || 'website',
    bodyHtml: route.bodyHtml,
    extraSchemas: route.extraSchemas || []
  })

  const targetFile = path.join(routeDir, 'index.html')
  fs.writeFileSync(targetFile, customHtml, 'utf-8')
  console.log(`  ✓ Creado: dist/${route.path}/index.html`)
}

// 4. Generar sitemap.xml sincronizado automáticamente con rutas activas e imágenes oficiales (nombres SEO limpios en /og/)
const today = new Date().toISOString().split('T')[0]
const sitemapEntries = [
  {
    loc: `${SITE_URL}/`,
    lastmod: today,
    changefreq: 'daily',
    priority: '1.0',
    image: toSeoImageUrl('home'),
    imageTitle: 'Propiedades, Terrenos y Casas en Venta en Juliaca, San Román - Nexus Tour 360°'
  },
  ...routes.map((r) => ({
    loc: `${SITE_URL}/${r.path}/`,
    lastmod: today,
    changefreq: r.changefreq || 'weekly',
    priority: r.priority || '0.85',
    image: r.image ? toSeoImageUrl(r.path) : null,
    imageTitle: r.image ? r.title : null
  }))
]

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${sitemapEntries
  .map((u) => {
    const imageBlock = u.image
      ? `
    <image:image>
      <image:loc>${escapeHtml(u.image)}</image:loc>
      <image:title>${escapeHtml(u.imageTitle || '')}</image:title>
    </image:image>`
      : ''
    return `  <url>
    <loc>${escapeHtml(u.loc)}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>${imageBlock}
  </url>`
  })
  .join('\n')}
</urlset>
`

fs.writeFileSync(path.join(distDir, 'sitemap.xml'), sitemapXml, 'utf-8')
fs.writeFileSync(path.join(publicDir, 'sitemap.xml'), sitemapXml, 'utf-8')
console.log(`✅ Sitemap con imágenes actualizado automáticamente (${sitemapEntries.length} URLs activas) en dist/sitemap.xml y public/sitemap.xml.`)
