/**
 * build-i18n.mjs — genera las versiones por idioma del sitio para SEO.
 *
 * Lee index.html (fuente única, en español) y produce en/, fr/, de/, it/, he/, ar/, ru/ con:
 *  - <html lang> correcto (+ dir="rtl" en hebreo y árabe) y <head> traducido (title, description, og, twitter, canonical, og:url)
 *  - rutas de assets root-absolute (/assets/...) para que funcionen desde subdirectorios
 *  - JSON-LD (descripción del negocio + FAQPage) traducido desde el propio i18n
 *  - hreflang heredado del index.html
 *
 * El contenido del <body> se PRE-TRADUCE en build (data-i18n / data-i18n-html /
 * data-i18n-ph), de modo que Googlebot y Bing leen el idioma correcto ya en el HTML,
 * sin depender de ejecutar JS. El JS sigue re-aplicando en runtime (idempotente),
 * lo que permite el cambio de idioma dentro de la misma página.
 *
 * Además (SEO), en index.html Y en cada idioma:
 *  - escribe la flota como HTML estático entre <!-- FLEET-STATIC:START/END --> a partir de FLEET,
 *    para que buscadores y redes vean los modelos sin ejecutar JS
 *  - genera el JSON-LD LocalBusiness (con catálogo de motos y precios sacados de FLEET y RATE_*)
 *    y el FAQPage desde las traducciones
 *  - actualiza <lastmod> en sitemap.xml para las páginas con cambios sin commitear (git)
 * index.html se reescribe en su sitio solo en esos bloques generados.
 *
 * Uso:  node build-i18n.mjs   (re-ejecutar tras editar index.html)
 */
import fs from 'fs';
import { execSync } from 'child_process';

const BASE = 'https://bitride.rent';
const LANGS = ['en', 'fr', 'de', 'it', 'he', 'ar', 'ru'];
const RTL_LANGS = ['he', 'ar'];
const htmlOpen = lang => `<html lang="${lang}"${RTL_LANGS.includes(lang) ? ' dir="rtl"' : ''}>`;

// Metadatos del <head> y descripciones del negocio por idioma (el title sale del i18n).
const META = {
  en: {
    locale: 'en_US',
    desc: 'Rent a motorcycle or automatic scooter in Havana and ride all of Cuba. Unlimited mileage, helmet included and citywide delivery. Pay with Bitcoin or cash. From 30 USD/day.',
    bizDesc: 'Motorcycle (Hurricane 250cc, Bera SBR 150, Lexzuki 150, Diana GN125) and automatic scooter (Tank 200) rental in Havana, Cuba. Unlimited mileage and helmet included, delivery across Havana. Pay with Bitcoin (Lightning), cash or crypto.',
  },
  fr: {
    locale: 'fr_FR',
    desc: 'Louez une moto ou un scooter automatique à La Havane et parcourez Cuba. Kilométrage illimité, casque inclus et livraison en ville. Payez en Bitcoin ou espèces. Dès 30 USD/jour.',
    bizDesc: 'Location de motos (Hurricane 250cc, Bera SBR 150, Lexzuki 150, Diana GN125) et de scooters automatiques (Tank 200) à La Havane, Cuba. Kilométrage illimité et casque inclus, livraison dans toute La Havane. Payez en Bitcoin (Lightning), espèces ou crypto.',
  },
  de: {
    locale: 'de_DE',
    desc: 'Miete ein Motorrad oder einen Automatik-Roller in Havanna und erkunde Kuba. Unbegrenzte Kilometer, Helm inklusive, Lieferung stadtweit. Zahlung per Bitcoin oder bar. Ab 30 USD/Tag.',
    bizDesc: 'Verleih von Motorrädern (Hurricane 250cc, Bera SBR 150, Lexzuki 150, Diana GN125) und Automatik-Rollern (Tank 200) in Havanna, Kuba. Unbegrenzte Kilometer und Helm inklusive, Lieferung in ganz Havanna. Zahlung per Bitcoin (Lightning), bar oder Krypto.',
  },
  it: {
    locale: 'it_IT',
    desc: "Noleggia una moto o uno scooter automatico a L'Avana e gira tutta Cuba. Chilometri illimitati, casco incluso e consegna in città. Paga in Bitcoin o contanti. Da 30 USD/giorno.",
    bizDesc: "Noleggio di moto (Hurricane 250cc, Bera SBR 150, Lexzuki 150, Diana GN125) e scooter automatici (Tank 200) a L'Avana, Cuba. Chilometraggio illimitato e casco incluso, consegna in tutta L'Avana. Paga in Bitcoin (Lightning), contanti o cripto.",
  },
  he: {
    locale: 'he_IL',
    desc: 'השכרת אופנועים וקטנועים אוטומטיים בקובה: מסירה בהוואנה וקילומטראז׳ ללא הגבלה לטייל בכל האי. קסדה כלולה, תשלום בביטקוין או במזומן. החל מ־30 USD ליום.',
    keywords: 'השכרת אופנועים בקובה, השכרת אופנוע בהוואנה, השכרת קטנועים בקובה, השכרת קטנוע בהוואנה, קטנוע אוטומטי בקובה, השכרת טוסטוס בקובה, טיול אופנועים בקובה, טיול לקובה על אופנוע, אופנוע בהאוואנה, Hurricane 250cc, Tank 200, Bera SBR 150, Lexzuki 150, Diana GN125, ביטקוין',
    offerName: 'השכרת אופנועים וקטנועים אוטומטיים ליום (Hurricane 250cc, Tank 200, Bera SBR 150, Lexzuki 150, Diana GN125)',
    bizDesc: 'השכרת אופנועים (Hurricane 250cc, Bera SBR 150, Lexzuki 150, Diana GN125) וקטנועים אוטומטיים (Tank 200) בהוואנה, קובה. קילומטראז׳ ללא הגבלה וקסדה כלולה, מסירה בכל הוואנה. תשלום בביטקוין (Lightning), במזומן או בקריפטו.',
  },
  // Árabe estándar (MSA) para todos los países árabes. keywords cubre los sinónimos
  // regionales: دراجة نارية (MSA), موتوسيكل (Egipto), موتور (Levante), دباب (Golfo),
  // كراء/موطور (Magreb) y los verbos تأجير / إيجار / استئجار.
  ar: {
    locale: 'ar_AR',
    desc: 'تأجير دراجات نارية وسكوتر أوتوماتيك في كوبا: توصيل في هافانا وكيلومترات غير محدودة لتجوب الجزيرة كلها. خوذة مشمولة، والدفع بالبيتكوين أو نقدًا. ابتداءً من 30 USD لليوم.',
    keywords: 'تأجير دراجات نارية في كوبا, استئجار دراجة نارية في هافانا, إيجار دراجة نارية في كوبا, تأجير موتوسيكل في كوبا, إيجار موتوسيكل في هافانا, تأجير موتور في كوبا, تأجير دباب في كوبا, تأجير سكوتر في كوبا, استئجار سكوتر في هافانا, سكوتر أوتوماتيك كوبا, دراجة نارية أوتوماتيك هافانا, كراء دراجة نارية في كوبا, كراء موطور في كوبا, جولة بالدراجة النارية في كوبا, السياحة في كوبا, Hurricane 250cc, Tank 200, Bera SBR 150, Lexzuki 150, Diana GN125, بيتكوين',
    offerName: 'تأجير يومي لدراجات نارية وسكوتر أوتوماتيك (Hurricane 250cc، Tank 200، Bera SBR 150، Lexzuki 150، Diana GN125)',
    bizDesc: 'تأجير دراجات نارية (Hurricane 250cc, Bera SBR 150, Lexzuki 150, Diana GN125) وسكوتر أوتوماتيك (Tank 200) في هافانا، كوبا. كيلومترات غير محدودة وخوذة مشمولة، وتوصيل في كل أنحاء هافانا. الدفع بالبيتكوين (Lightning) أو نقدًا أو بالعملات المشفرة.',
  },
  // Ruso: Google y Yandex (este último sí usa la meta keywords). Cubre аренда/прокат/напрокат,
  // мотоцикл/байк/скутер/мопед, el sufijo «на Кубе» y la búsqueda de скутер с автоматом.
  ru: {
    locale: 'ru_RU',
    desc: 'Аренда мотоцикла или скутера-автомата на Кубе: доставка по Гаване и безлимитный пробег по всему острову. Шлем включён, оплата биткоином или наличными. От 30 USD в день.',
    keywords: 'аренда мотоцикла на Кубе, прокат мотоциклов Куба, аренда мотоцикла в Гаване, мотоцикл напрокат Гавана, аренда скутера на Кубе, прокат скутера в Гаване, аренда мопеда на Кубе, прокат мопеда Гавана, скутер с автоматом Куба, аренда байка на Кубе, мототур по Кубе, путешествие по Кубе на мотоцикле, Гавана Варадеро на мотоцикле, Hurricane 250cc, Tank 200, Bera SBR 150, Lexzuki 150, Diana GN125, оплата биткоином',
    offerName: 'Аренда мотоциклов и скутеров-автоматов посуточно (Hurricane 250cc, Tank 200, Bera SBR 150, Lexzuki 150, Diana GN125)',
    bizDesc: 'Аренда мотоциклов (Hurricane 250cc, Bera SBR 150, Lexzuki 150, Diana GN125) и скутеров-автоматов (Tank 200) в Гаване, Куба. Безлимитный пробег и шлем включены, доставка по всей Гаване. Оплата биткоином (Lightning), наличными или криптовалютой.',
  },
};

META.es = {
  locale: 'es_ES',
  offerName: 'Alquiler de motos y scooters automáticos por día (Hurricane 250cc, Tank 200, Bera SBR 150, Lexzuki 150, Diana GN125)',
  bizDesc: 'Alquiler de motos (Hurricane 250cc, Bera SBR 150, Lexzuki 150, Diana GN125) y scooters automáticos (Tank 200) en La Habana, Cuba. Kilometraje ilimitado y casco incluido, entrega en toda La Habana. Paga en Bitcoin (Lightning), efectivo o cripto.',
};
for (const lang of ['en', 'fr', 'de', 'it']) {
  META[lang].offerName ??= {
    en: 'Daily motorcycle and automatic scooter rental (Hurricane 250cc, Tank 200, Bera SBR 150, Lexzuki 150, Diana GN125)',
    fr: 'Location de motos et de scooters automatiques à la journée (Hurricane 250cc, Tank 200, Bera SBR 150, Lexzuki 150, Diana GN125)',
    de: 'Tagesmiete für Motorräder und Automatik-Roller (Hurricane 250cc, Tank 200, Bera SBR 150, Lexzuki 150, Diana GN125)',
    it: 'Noleggio giornaliero di moto e scooter automatici (Hurricane 250cc, Tank 200, Bera SBR 150, Lexzuki 150, Diana GN125)',
  }[lang];
}

let html = fs.readFileSync('index.html', 'utf8');

// Extraer el objeto TRANSLATIONS del HTML (fuente única de verdad).
const m = html.match(/const TRANSLATIONS = (\{[\s\S]*?\n\});/);
if (!m) { console.error('No se encontró TRANSLATIONS en index.html'); process.exit(1); }
const TRANSLATIONS = new Function('return (' + m[1] + ')')();

const setMeta = (s, re, val) => s.replace(re, (_m, p1, p2) => p1 + val + p2);

// ── Pre-traducción del <body> (SEO) ───────────────────────────────
// Replica en build lo que el JS hace en runtime (applyLang):
//   data-i18n      → textContent   (texto plano, se escapa)
//   data-i18n-html → innerHTML     (contenido con markup, se inserta tal cual)
//   data-i18n-ph   → placeholder   (atributo del <input>)
//   data-i18n-aria → aria-label    (accesibilidad)
//   data-i18n-alt  → alt           (accesibilidad + Google Imágenes)
// Así Googlebot/Bing ven el idioma correcto en la primera lectura del HTML,
// sin depender de ejecutar JS. El JS sigue re-aplicando en runtime (idempotente).
const escText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

// Busca el cierre </tag> que corresponde a la apertura, contando anidamiento
// del mismo nombre de tag. Devuelve el índice del '<' de cierre, o -1.
function findMatchingClose(str, tag, fromIdx) {
  const lc = str.toLowerCase(), t = tag.toLowerCase();
  const openTok = '<' + t, closeTok = '</' + t;
  const isBoundary = c => c === '' || c === ' ' || c === '>' || c === '/' || c === '\n' || c === '\t' || c === '\r';
  let depth = 1, i = fromIdx;
  while (i < str.length) {
    const nOpen = lc.indexOf(openTok, i), nClose = lc.indexOf(closeTok, i);
    if (nClose === -1) return -1;
    if (nOpen !== -1 && nOpen < nClose) {
      if (isBoundary(lc.charAt(nOpen + openTok.length))) depth++;
      i = nOpen + openTok.length;
    } else {
      if (isBoundary(lc.charAt(nClose + closeTok.length))) { if (--depth === 0) return nClose; }
      i = nClose + closeTok.length;
    }
  }
  return -1;
}

function translateBody(src, T) {
  // 1) Atributos: placeholder (data-i18n-ph), aria-label (data-i18n-aria) y alt (data-i18n-alt).
  //    Reescribe (o añade) el atributo destino en el tag de apertura.
  let s = src;
  for (const [dataAttr, targetAttr] of [['data-i18n-ph', 'placeholder'], ['data-i18n-aria', 'aria-label'], ['data-i18n-alt', 'alt']]) {
    const hookRe = new RegExp(`<([a-zA-Z0-9]+)((?:[^>]*?)\\b${dataAttr}="([^"]+)"(?:[^>]*?))>`, 'g');
    // (?<![\\w-]): que "alt" no coincida dentro de "data-i18n-alt"
    const hasAttr = new RegExp(`(?<![\\w-])${targetAttr}="`);
    const replAttr = new RegExp(`(?<![\\w-])${targetAttr}="[^"]*"`);
    s = s.replace(hookRe, (full, tag, attrs, key) => {
      const val = T[key];
      if (val === undefined) return full;
      const v = escAttr(val);
      const newAttrs = hasAttr.test(attrs)
        ? attrs.replace(replAttr, `${targetAttr}="${v}"`)
        : `${attrs} ${targetAttr}="${v}"`;
      return `<${tag}${newAttrs}>`;
    });
  }

  // 2) Contenido interno: data-i18n (texto) y data-i18n-html (markup).
  const attrRe = /<([a-zA-Z0-9]+)[^>]*?\bdata-i18n(-html)?="([^"]+)"[^>]*?>/g;
  let outp = '', last = 0, mm;
  while ((mm = attrRe.exec(s)) !== null) {
    const tag = mm[1], isHtml = !!mm[2], key = mm[3];
    const afterOpen = attrRe.lastIndex;
    const val = T[key];
    if (val === undefined) continue;
    const closeIdx = findMatchingClose(s, tag, afterOpen);
    if (closeIdx === -1) continue;
    outp += s.slice(last, afterOpen) + (isHtml ? val : escText(val));
    last = closeIdx;
    attrRe.lastIndex = closeIdx;  // no re-escanear el interior ya reemplazado
  }
  return outp + s.slice(last);
}

function buildFaqBlock(T) {
  const faq = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [1, 2, 3, 4, 5].map(i => ({
      '@type': 'Question',
      name: T['faq.q' + i],
      acceptedAnswer: { '@type': 'Answer', text: T['faq.a' + i] },
    })),
  };
  const body = JSON.stringify(faq, null, 2).split('\n').map(l => '    ' + l).join('\n');
  return `  <!-- FAQ structured data (rich results) -->\n  <script type="application/ld+json">\n${body}\n  </script>`;
}

// ── Flota (FLEET) y tarifas (RATE_*) desde el JS de index.html ─────────
const fleetM = html.match(/const FLEET = (\[[\s\S]*?\n\]);/);
if (!fleetM) { console.error('No se encontró FLEET en index.html'); process.exit(1); }
const FLEET = new Function('return (' + fleetM[1] + ')')();
const rate = name => {
  const r = html.match(new RegExp(`const ${name}\\s*=\\s*(\\d+)`));
  if (!r) { console.error(`No se encontró ${name} en index.html`); process.exit(1); }
  return Number(r[1]);
};
const PRICE_MIN = rate('RATE_LONG'), PRICE_MAX = rate('RATE_STD');

// Igual que t() en runtime: idioma pedido, si falta español, si falta la clave
const tr = T => k => T[k] ?? TRANSLATIONS.es[k] ?? k;

// HTML estático de la flota: mismo marcado que renderFleetFallback()/renderStaticFleetModel().
// Todas las fichas van en el HTML (para buscadores); solo la primera se ve hasta que carga el JS.
function renderFleetStatic(T) {
  const t = tr(T);
  const tabs = FLEET.map((m, i) =>
    `<button class="fleet-tab${i === 0 ? ' active' : ''}" data-idx="${i}">${escText(m.name.toUpperCase())}<span class="fleet-tab-bar"></span></button>`).join('');
  const panels = FLEET.map((m, i) => {
    const specs = m.specs.map(([l, v]) =>
      `<div class="fleet-spec-cell"><div class="fleet-spec-lbl">${escText(t(l))}</div><div class="fleet-spec-val">${escText(v[0] === '@' ? t(v.slice(1)) : v)}</div></div>`).join('');
    const units = Math.max(1, m.units);
    const dots = Array.from({ length: Math.min(units, 5) }, () => '<div class="fleet-unit-dot"></div>').join('');
    const avail = units === 1 ? t('fleet.unit') : t('fleet.units').replace('{n}', units);
    const bookUrl = 'https://wa.me/5355003336?text=' + encodeURIComponent(t('wa.bikehello').replace('{bike}', m.name));
    return `<div class="fleet-showcase"${i === 0 ? '' : ' hidden'}>
        <div class="fleet-img-panel">
          <div class="fleet-img-glow"></div>
          <div class="fleet-img-shadow"></div>
          <img src="${m.img}" alt="${escAttr(m.name + ' · ' + t('fleet.' + m.id + '.type'))}" width="800" height="800"${i === 0 ? '' : ' loading="lazy"'}
            style="width:92%;height:auto;padding:32px 0 48px;position:relative;z-index:2;">
          <div class="fleet-ghost-num" style="white-space:nowrap;overflow:hidden;font-size:clamp(36px,7vw,96px);">${escText(m.ghost)}</div>
        </div>
        <div class="fleet-info-panel">
          <h3 class="fleet-model-name">${escText(m.brand)}<br><span class="acc">${escText(m.model)}</span></h3>
          <p class="fleet-model-desc">${escText(t('fleet.' + m.id + '.desc'))}</p>
          <div class="fleet-specs">${specs}</div>
          <div class="fleet-units">
            <div class="fleet-units-dots">${dots}</div>
            <div class="fleet-units-label">${escText(avail)}</div>
          </div>
          <a href="${escAttr(bookUrl)}" target="_blank" rel="noopener" class="btn-solid" style="align-self:flex-start;text-decoration:none;">${escText(t('fleet.cta'))}</a>
        </div>
      </div>`;
  }).join('\n      ');
  return `<!-- FLEET-STATIC:START -->
    <div id="fleet-tabs-wrap" class="fleet-tabs rev" style="margin-top:52px;margin-bottom:2px;">${tabs}</div>
    <div id="fleet-showcase-wrap" class="rev">
      ${panels}
    </div>
    <!-- FLEET-STATIC:END -->`;
}
const FLEET_RE = /<!-- FLEET-STATIC:START -->[\s\S]*?<!-- FLEET-STATIC:END -->/;

// JSON-LD LocalBusiness por idioma, con catálogo de motos y rango de precio por día.
const SAME_AS = [
  'https://instagram.com/bitridego',
  'https://www.tiktok.com/@bitridego',
  'https://youtube.com/@bitridego',
  'https://x.com/bitridego',
  'https://t.me/bitridego',
  'https://www.facebook.com/profile.php?id=61591679190865',
  'https://whatsapp.com/channel/0029Vb9C0GVFsn0oVP6AjH3n',
];
function buildBusinessBlock(lang, T) {
  const t = tr(T), meta = META[lang];
  const url = lang === 'es' ? `${BASE}/` : `${BASE}/${lang}/`;
  const biz = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    '@id': `${BASE}/#business`,
    name: 'Bitride',
    description: meta.bizDesc,
    url,
    image: `${BASE}/assets/lugares/habana-capitolio.jpg`,
    logo: `${BASE}/assets/logo/bitride-logo-transparent.png`,
    telephone: '+5355003336',
    priceRange: `${PRICE_MIN}–${PRICE_MAX} USD/día`.replace('día', lang === 'es' ? 'día' : 'day'),
    currenciesAccepted: 'USD, BTC',
    paymentAccepted: 'Bitcoin (Lightning), Efectivo, Cripto',
    // Entrega en La Habana; con la moto se recorre toda Cuba
    areaServed: [{ '@type': 'City', name: 'La Habana' }, { '@type': 'Country', name: 'Cuba' }],
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Reparto Aldabo',
      addressLocality: 'Boyeros',
      addressRegion: 'La Habana',
      addressCountry: 'CU',
    },
    geo: { '@type': 'GeoCoordinates', latitude: 23.057168, longitude: -82.379132 },
    hasMap: 'https://maps.google.com/?cid=17216262053336677852',
    makesOffer: {
      '@type': 'AggregateOffer',
      name: meta.offerName,
      priceCurrency: 'USD',
      lowPrice: String(PRICE_MIN),
      highPrice: String(PRICE_MAX),
      offerCount: String(FLEET.length),
    },
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: t('fleet.eyebrow'),
      itemListElement: FLEET.map(m => ({
        '@type': 'Offer',
        itemOffered: {
          '@type': 'Service',
          name: `${m.name} · ${t('fleet.' + m.id + '.type')}`,
          description: t('fleet.' + m.id + '.desc'),
          image: `${BASE}/${m.img}`,
        },
        priceSpecification: {
          '@type': 'UnitPriceSpecification',
          priceCurrency: 'USD',
          minPrice: PRICE_MIN,
          maxPrice: PRICE_MAX,
          unitCode: 'DAY',
        },
      })),
    },
    sameAs: SAME_AS,
  };
  const body = JSON.stringify(biz, null, 2).split('\n').map(l => '  ' + l).join('\n');
  return `<!-- Structured data (SEO) — generado por build-i18n.mjs -->\n  <script type="application/ld+json">\n${body}\n  </script>`;
}
const BIZ_RE = /<!-- Structured data \(SEO\)[^>]*-->\n  <script type="application\/ld\+json">[\s\S]*?<\/script>/;
const FAQ_RE = /  <!-- FAQ structured data \(rich results\) -->\n  <script type="application\/ld\+json">[\s\S]*?<\/script>/;

// Bloques generados que comparten index.html (es) y los idiomas
function applyGenerated(src, lang, T) {
  for (const [re, name] of [[FLEET_RE, 'FLEET-STATIC'], [BIZ_RE, 'LocalBusiness'], [FAQ_RE, 'FAQPage']])
    if (!re.test(src)) { console.error(`No se encontró el bloque ${name} en index.html`); process.exit(1); }
  return src
    .replace(FLEET_RE, () => renderFleetStatic(T))
    .replace(BIZ_RE, () => buildBusinessBlock(lang, T))
    .replace(FAQ_RE, () => buildFaqBlock(T));
}

// index.html (es): reescribir en su sitio solo los bloques generados
{
  const updated = applyGenerated(html, 'es', TRANSLATIONS.es);
  if (updated !== html) { fs.writeFileSync('index.html', updated); console.log('actualizado index.html (bloques generados)'); }
  html = updated;
}

for (const lang of LANGS) {
  const T = TRANSLATIONS[lang];
  const meta = META[lang];
  let out = applyGenerated(html, lang, T);
  // Selector de idiomas: marcar como activo el idioma de la página
  out = out.replace('class="lang-option active" data-lang="es"', 'class="lang-option" data-lang="es"')
           .replace(`class="lang-option" data-lang="${lang}"`, `class="lang-option active" data-lang="${lang}"`);

  out = out.replace('<html lang="es">', htmlOpen(lang));
  out = out.replace(/<title>[^<]*<\/title>/, `<title>${T.title}</title>`);
  out = setMeta(out, /(<meta name="description" content=")[^"]*(">)/, meta.desc);
  if (meta.keywords) out = setMeta(out, /(<meta name="keywords" content=")[^"]*(">)/, meta.keywords);
  out = setMeta(out, /(<meta property="og:title" content=")[^"]*(">)/, T.title);
  out = setMeta(out, /(<meta property="og:description" content=")[^"]*(">)/, meta.desc);
  out = out.replace('<meta property="og:locale" content="es_ES">', `<meta property="og:locale" content="${meta.locale}">`);
  out = setMeta(out, /(<meta name="twitter:title" content=")[^"]*(">)/, T.title);
  out = setMeta(out, /(<meta name="twitter:description" content=")[^"]*(">)/, meta.desc);

  // canonical + og:url → URL del idioma
  out = out.replace('<link rel="canonical" href="https://bitride.rent/">', `<link rel="canonical" href="${BASE}/${lang}/">`);
  out = out.replace('<meta property="og:url" content="https://bitride.rent/">', `<meta property="og:url" content="${BASE}/${lang}/">`);

  // assets relativos → root-absolute (funcionan desde /xx/)
  out = out.replace(/'assets\//g, "'/assets/").replace(/"assets\//g, '"/assets/');

  // Botón flotante de WhatsApp: mensaje inicial en el idioma de la página (el JS lo re-aplica).
  out = out.replace('https://wa.me/5355003336?text=Hola%2C+me+interesa+alquilar+una+moto+en+Bitride', 'https://wa.me/5355003336?text=' + encodeURIComponent(T['wa.float']));

  // Pre-traducir el <body> para que Googlebot/Bing lean el idioma sin ejecutar JS.
  out = translateBody(out, T);

  fs.mkdirSync(lang, { recursive: true });
  fs.writeFileSync(`${lang}/index.html`, out);
  console.log(`generado ${lang}/index.html  (lang=${lang}, title="${T.title}")`);
}

// ── Página de hosts (hosts.html) ──────────────────────
// El <body> se traduce en runtime por JS; aquí solo el <head> (SEO) por idioma.
const ANF_META = {
  en: {
    title: 'Rent out your motorcycle in Cuba and earn · Bitride',
    desc: 'Rent out your motorcycle in Cuba with Bitride and earn. You provide the bike; we bring the clients and handle bookings, payment and delivery. Fill in the form and we contact you.',
    svcName: 'Rent out your motorcycle with Bitride',
    svcType: 'Motorcycle rental management for owners',
    svcDesc: 'List your motorcycle in Cuba with Bitride. We bring the clients and handle bookings, payment and delivery; you get your share.',
  },
  fr: {
    title: 'Louez votre moto à Cuba et gagnez · Bitride',
    desc: "Louez votre moto à Cuba avec Bitride et gagnez. Vous fournissez la moto ; nous apportons les clients et gérons réservations, paiement et livraison. Remplissez le formulaire.",
    svcName: 'Louez votre moto avec Bitride',
    svcType: 'Gestion de location de motos pour propriétaires',
    svcDesc: "Proposez votre moto à Cuba avec Bitride. Nous apportons les clients et gérons réservations, paiement et livraison ; vous recevez votre part.",
  },
  de: {
    title: 'Vermiete dein Motorrad in Kuba und verdiene · Bitride',
    desc: 'Vermiete dein Motorrad in Kuba mit Bitride und verdiene. Du stellst das Motorrad; wir bringen die Kunden und übernehmen Buchung, Zahlung und Übergabe. Fülle das Formular aus.',
    svcName: 'Vermiete dein Motorrad mit Bitride',
    svcType: 'Vermietungsverwaltung von Motorrädern für Eigentümer',
    svcDesc: 'Biete dein Motorrad in Kuba mit Bitride an. Wir bringen die Kunden und übernehmen Buchung, Zahlung und Übergabe; du bekommst deinen Anteil.',
  },
  it: {
    title: 'Affitta la tua moto a Cuba e guadagna · Bitride',
    desc: 'Affitta la tua moto a Cuba con Bitride e guadagna. Tu fornisci la moto; noi portiamo i clienti e gestiamo prenotazioni, pagamento e consegna. Compila il modulo e ti contattiamo.',
    svcName: 'Affitta la tua moto con Bitride',
    svcType: 'Gestione del noleggio di moto per proprietari',
    svcDesc: "Metti la tua moto a rendere a Cuba con Bitride. Noi portiamo i clienti e gestiamo prenotazioni, pagamento e consegna; tu ricevi la tua parte.",
  },
  he: {
    title: 'השכירו את האופנוע שלכם בקובה והרוויחו · Bitride',
    desc: 'השכירו את האופנוע שלכם בקובה עם Bitride והרוויחו. אתם מביאים את האופנוע; אנחנו מביאים את הלקוחות ומטפלים בהזמנות, בתשלום ובמסירה. מלאו את הטופס וניצור קשר.',
    svcName: 'השכירו את האופנוע שלכם עם Bitride',
    svcType: 'ניהול השכרת אופנועים לבעלים',
    svcDesc: 'הציעו את האופנוע שלכם בקובה עם Bitride. אנחנו מביאים את הלקוחות ומטפלים בהזמנות, בתשלום ובמסירה; אתם מקבלים את החלק שלכם.',
  },
  ar: {
    title: 'أجّر دراجتك النارية في كوبا واربح · Bitride',
    desc: 'أجّر دراجتك النارية في كوبا مع Bitride واربح. أنت تقدّم الدراجة؛ ونحن نجلب العملاء وندير الحجوزات والدفع والتسليم. املأ النموذج وسنتواصل معك.',
    svcName: 'أجّر دراجتك النارية مع Bitride',
    svcType: 'إدارة تأجير الدراجات النارية للمُلّاك',
    svcDesc: 'اعرض دراجتك النارية في كوبا مع Bitride. نحن نجلب العملاء وندير الحجوزات والدفع والتسليم؛ وأنت تحصل على حصتك.',
  },
  ru: {
    title: 'Сдайте свой мотоцикл в аренду на Кубе и зарабатывайте · Bitride',
    desc: 'Сдавайте свой мотоцикл в аренду на Кубе с Bitride и зарабатывайте. Вы предоставляете мотоцикл; мы находим клиентов и берём на себя бронирования, оплату и доставку. Заполните форму, и мы свяжемся с вами.',
    svcName: 'Сдайте свой мотоцикл в аренду с Bitride',
    svcType: 'Управление арендой мотоциклов для владельцев',
    svcDesc: 'Разместите свой мотоцикл на Кубе в Bitride. Мы находим клиентов и берём на себя бронирования, оплату и доставку; вы получаете свою долю.',
  },
};

const anfHtml = fs.readFileSync('hosts.html', 'utf8');
// TRANSLATIONS propio de hosts.html (fuente para pre-traducir su <body>).
const anfM = anfHtml.match(/const TRANSLATIONS = (\{[\s\S]*?\n\});/);
if (!anfM) { console.error('No se encontró TRANSLATIONS en hosts.html'); process.exit(1); }
const ANF_TRANSLATIONS = new Function('return (' + anfM[1] + ')')();

for (const lang of LANGS) {
  const meta = ANF_META[lang];
  let out = anfHtml;
  out = out.replace('<html lang="es">', htmlOpen(lang));
  out = out.replace(/<title>[^<]*<\/title>/, `<title>${meta.title}</title>`);
  out = setMeta(out, /(<meta name="description" content=")[^"]*(">)/, meta.desc);
  out = setMeta(out, /(<meta property="og:title" content=")[^"]*(">)/, meta.title);
  out = setMeta(out, /(<meta property="og:description" content=")[^"]*(">)/, meta.desc);
  out = out.replace('<meta property="og:locale" content="es_ES">', `<meta property="og:locale" content="${META[lang].locale}">`);
  out = out.replace('<link rel="canonical" href="https://bitride.rent/hosts.html">', `<link rel="canonical" href="${BASE}/${lang}/hosts.html">`);
  out = out.replace('<meta property="og:url" content="https://bitride.rent/hosts.html">', `<meta property="og:url" content="${BASE}/${lang}/hosts.html">`);
  // JSON-LD Service (programa para propietarios) traducido
  out = out.replace('"name": "Renta tu moto con Bitride"', `"name": ${JSON.stringify(meta.svcName)}`);
  out = out.replace('"serviceType": "Gestión de alquiler de motos para propietarios"', `"serviceType": ${JSON.stringify(meta.svcType)}`);
  out = out.replace('"description": "Pon tu moto a rentar en Cuba con Bitride. Nosotros ponemos los clientes y gestionamos reservas, cobro y entrega; tú recibes tu parte."', `"description": ${JSON.stringify(meta.svcDesc)}`);
  out = out.replace('"url": "https://bitride.rent/hosts.html"', `"url": "${BASE}/${lang}/hosts.html"`);
  out = out.replace(/'assets\//g, "'/assets/").replace(/"assets\//g, '"/assets/');
  // Pre-traducir el <body> (incluye placeholders del formulario) para SEO.
  out = translateBody(out, ANF_TRANSLATIONS[lang]);
  fs.mkdirSync(lang, { recursive: true });
  fs.writeFileSync(`${lang}/hosts.html`, out);
  console.log(`generado ${lang}/hosts.html  (lang=${lang}, title="${meta.title}")`);
}

// ── sitemap.xml: <lastmod> = hoy en las páginas con cambios sin commitear ─────
// (git diff contra HEAD; así la fecha solo cambia cuando la página cambia de verdad)
try {
  const changed = new Set(execSync('git status --porcelain --untracked-files=all', { encoding: 'utf8' })
    .split('\n').filter(Boolean).map(l => l.slice(3).replace(/^"|"$/g, '')));
  const today = new Date().toISOString().slice(0, 10);
  const fileFor = loc => {
    const path = loc.replace(BASE + '/', '');
    return path === '' ? 'index.html' : path.endsWith('/') ? path + 'index.html' : path;
  };
  const sm = fs.readFileSync('sitemap.xml', 'utf8');
  let touched = 0;
  const outSm = sm.replace(/<url>[\s\S]*?<\/url>/g, block => {
    const loc = (block.match(/<loc>([^<]+)<\/loc>/) || [])[1];
    if (!loc || !changed.has(fileFor(loc))) return block;
    touched++;
    return block.replace(/<lastmod>[^<]*<\/lastmod>/, `<lastmod>${today}</lastmod>`);
  });
  if (outSm !== sm) fs.writeFileSync('sitemap.xml', outSm);
  console.log(`sitemap.xml: lastmod=${today} en ${touched} URL(s) con cambios`);
} catch (e) {
  console.warn('sitemap.xml: no se actualizó lastmod (¿git no disponible?)', e.message);
}

console.log('Listo. Re-ejecuta este script tras editar index.html o hosts.html.');
