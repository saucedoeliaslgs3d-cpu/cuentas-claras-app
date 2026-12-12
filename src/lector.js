// Lee el texto de resúmenes de tarjeta y facturas de luz, todo en el teléfono.
// Formatos conocidos: Galicia (Visa y Mastercard, también las ex HSBC), Banco Santa Fe (Visa),
// BBVA (Visa), Mercado Pago y EPE (luz). Si no reconoce el formato, devuelve lo que pudo y
// la pantalla de revisión deja corregir todo a mano.

const MES = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12,
  jan: 1, apr: 4, aug: 8, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');
const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const mesNum = (s) => MES[sinTildes(String(s)).toLowerCase().slice(0, 3)] || 0;

// "1.786.056,80" -> 1786056.8 · "21.688,33-" -> -21688.33 · "-$ 186.712,66" · "$***7.831,51"
export function num(s) {
  if (s == null) return null;
  let t = String(s).replace(/[$*\s]/g, '');
  let neg = false;
  if (t.endsWith('-')) { neg = true; t = t.slice(0, -1); }
  if (t.startsWith('-')) { neg = !neg; t = t.slice(1); }
  if (!/^\d{1,3}(\.\d{3})*,\d{2}$|^\d+,\d{2}$/.test(t)) return null;
  const v = Number(t.replace(/\./g, '').replace(',', '.'));
  return neg ? -v : v;
}
const AMT = String.raw`-?\$?\s?-?\d{1,3}(?:\.\d{3})*,\d{2}-?`;
const reAmt = new RegExp(AMT, 'g');
const amts = (s) => (s.match(reAmt) || []).map(num).filter((v) => v != null);
const anio = (yy) => { const y = Number(yy); return y < 100 ? 2000 + y : y; };
const iso = (y, m, d) => (y && m && d ? `${y}-${pad(m)}-${pad(d)}` : null);

// año para fechas sin año (Mercado Pago): el más cercano a la fecha de referencia
function anioPasado(m, d, ref) {
  const r = ref || new Date();
  let y = r.getFullYear();
  if (new Date(y, m - 1, d) - r > 5 * 864e5) y -= 1;
  return y;
}
function anioCercano(m, d, ref) {
  const r = ref || new Date();
  let best = null;
  for (const y of [r.getFullYear() - 1, r.getFullYear(), r.getFullYear() + 1]) {
    const dist = Math.abs(new Date(y, m - 1, d) - r);
    if (!best || dist < best.dist) best = { y, dist };
  }
  return best.y;
}

// fecha al inicio de una línea de detalle: devuelve {fecha, resto}
function fechaInicio(l, ref) {
  let m;
  if ((m = l.match(/^(\d{1,2})-(\d{2}|[A-Za-z]{3})-(\d{2})\s+(.*)$/))) {
    const mm = /^\d+$/.test(m[2]) ? Number(m[2]) : mesNum(m[2]);
    return { fecha: iso(anio(m[3]), mm, Number(m[1])), resto: m[4] };
  }
  if ((m = l.match(/^(\d{1,2})\/([a-záé]{3})\s+(.*)$/i))) {
    const mm = mesNum(m[2]), dd = Number(m[1]);
    return { fecha: iso(anioPasado(mm, dd, ref), mm, dd), resto: m[3] };
  }
  // Prisma (Banco Santa Fe): "26 Noviem. 05 ..." = año, mes, día
  if ((m = l.match(/^(\d{2}) ([A-Za-zé]{3,})\.? (\d{2}) (.*)$/)) && mesNum(m[2])) {
    return { fecha: iso(anio(m[1]), mesNum(m[2]), Number(m[3])), resto: m[4] };
  }
  return null;
}

const NO_CONSUMO = /\b(SU PAGO|PAGO DE TARJETA|TOTAL A PAGAR|IMPUESTO|SELLOS?|COM\.? MANT|BONI(F)?\.? MANT|PERCEP|I\.V\.A|IVA RG|IIBB|INTERES|DB\.RG|SALDO)\b/i;
const esDolar = (s) => /USD\b|U\$S|\(USA/i.test(s);

// separa una línea de consumo en concepto, cuota y monto
function consumo(resto, conCuota) {
  if (/^\d{1,2}[-/]\w{2,3}[-/]\d{2}\b/.test(resto)) return null; // fila de fechas, no consumo
  let r = resto.replace(/^\d{3,}\s+/, '').replace(/^[*K]\s+/, '');
  const montos = r.match(new RegExp(`(?:\\s+(?:${AMT}))+\\s*\\*?\\s*$`));
  if (!montos) return null;
  const vals = amts(montos[0]);
  r = r.slice(0, montos.index).trim();
  let cuota = null, de = null, m;
  if (conCuota) {
    if ((m = r.match(/^(.*?)\s+(?:C\.|CUOTA\s*)?(\d{1,2})\/(\d{1,2})(?:\s+.*)?$/i)) && +m[2] >= 1 && +m[2] <= +m[3] && +m[3] <= 60) { cuota = +m[2]; de = +m[3]; r = m[1]; }
    else if ((m = r.match(/^(.*?)\s+(\d{1,2}) de (\d{1,2})(?:\s+.*)?$/i)) && +m[2] >= 1 && +m[2] <= +m[3]) { cuota = +m[2]; de = +m[3]; r = m[1]; }
  }
  // saca números de comprobante u operación del final
  const cola = /(\s+(-?\d{3,}|-0|\d{6,}\S*))+$/;
  r = r.replace(cola, '').replace(/\s+\S*USD\s+[\d.,]+$/i, '').replace(cola, '').trim();
  const dolar = esDolar(resto);
  return { concepto: r.replace(/\s+/g, ' '), cuota, de, monto: vals[0], dolar };
}

function detectar(t) {
  if (/EMPRESA PROVINCIAL DE LA ENERG/i.test(t)) return 'epe';
  if (/mercado ?pago|MercadoLibre S\.R\.L/i.test(t) && /Tarjeta de cr[eé]dito/i.test(t)) return 'mp';
  if (/30-50000319-3|BBVA/i.test(t)) return 'bbva';
  if (/30 69243266|Prox\.Cierre/i.test(t)) return 'santafe';
  if (/30-50000173-5|Resumen de tarjeta de credito/i.test(t)) return 'galicia';
  return 'otro';
}

export function leer(lineas, opts = {}) {
  const L = lineas.map((x) => (x || '').replace(/\s+/g, ' ').trim());
  const T = L.join('\n');
  const tipo = detectar(T);
  if (tipo === 'epe') return leerEpe(L);
  return leerTarjeta(L, tipo, opts);
}

function leerEpe(L) {
  const cuotas = [];
  for (const l of L) {
    const m = l.match(/Cuota (\d) (\d{2})\/(\d{2})\/(\d{4}) \$\s?([\d.*]+,\d{2})/);
    if (m && !cuotas.some((c) => c.n === +m[1])) cuotas.push({ n: +m[1], vencimiento: iso(+m[4], +m[3], +m[2]), monto: num(m[5]) });
  }
  if (!cuotas.length) {
    const i = L.findIndex((l) => /Fecha de Vencimiento Importe Total/i.test(l));
    const m = i >= 0 && L[i + 1].match(/(\d{2})\/(\d{2})\/(\d{4}) \$\s?([\d.*]+,\d{2})/);
    if (m) cuotas.push({ n: 1, vencimiento: iso(+m[3], +m[2], +m[1]), monto: num(m[4]) });
  }
  const cli = (L.join(' ').match(/N[uú]mero de Cliente: (\d+)/i) || [])[1] || '';
  const per = L.join(' ').match(/Desde: (\d{2}\/\d{2}\/\d{4}) Hasta: (\d{2}\/\d{2}\/\d{4})/);
  const total = (L.join(' ').match(/TOTAL \$\**([\d.]+,\d{2})/) || [])[1];
  const px = L.join(' ').match(/vencimiento pr[oó]xima Factura: (\d{2})\/(\d{2})\/(\d{4})/i);
  return { tipo: 'luz', empresa: 'EPE', prox_factura: px ? iso(+px[3], +px[2], +px[1]) : null, cliente: cli, periodo: per ? `${per[1]} al ${per[2]}` : '', total: num(total), cuotas };
}

function leerTarjeta(L, banco, opts) {
  const T = L.join('\n');
  const out = { tipo: 'tarjeta', banco, marca: '', cuenta: '', titular: '', cierre: null, vencimiento: null, prox_cierre: null, prox_vencimiento: null,
    total_pesos: null, total_dolares: 0, titulares: [], consumos: [] };
  let m;
  out.marca = (T.match(/Tarjeta Cr[eé]dito (VISA|MASTERCARD[ A-Z]*|AMEX)/i) || T.match(/(Visa Signature|Visa Platinum|Visa Gold|Visa)\b/i) || [])[1] || '';

  if (banco === 'galicia') {
    out.cuenta = (T.match(/N° (?:Cuenta|de Socio): ([\d-]+)/) || [])[1] || '';
    const i = L.findIndex((l) => /CUIT Banco/i.test(l));
    if (i >= 0) out.titular = L[i + 1];
    const f = L.find((l) => /^(\d{2}-\w{3}-\d{2} ){5}\d{2}-\w{3}-\d{2}$/.test(l));
    if (f) { const d = f.split(' ').map((x) => fechaInicio(x + ' x')?.fecha); out.cierre = d[2]; out.vencimiento = d[3]; out.prox_cierre = d[4] || null; out.prox_vencimiento = d[5] || null; }
    const t = L.find((l) => /^TOTAL A PAGAR /.test(l));
    if (t) { const v = amts(t); out.total_pesos = v[0]; out.total_dolares = v[1] || 0; }
  } else if (banco === 'santafe') {
    out.cuenta = (T.match(/VENTAS \w+ \d+ (\d{6,})/) || [])[1] || '';
    if ((m = T.match(/CIERRE (\d{2}) (\w{3}) (\d{2}) VENCIMIENTO (\d{2}) (\w{3}) (\d{2})/))) {
      out.cierre = iso(anio(m[3]), mesNum(m[2]), +m[1]); out.vencimiento = iso(anio(m[6]), mesNum(m[5]), +m[4]);
    }
    if ((m = T.match(/Prox\.Cierre: (\d{2}) (\w{3}) (\d{2}) Prox\.Vto\.: (\d{2}) (\w{3}) (\d{2})/))) {
      out.prox_cierre = iso(anio(m[3]), mesNum(m[2]), +m[1]); out.prox_vencimiento = iso(anio(m[6]), mesNum(m[5]), +m[4]);
    }
    const i = L.findIndex((l) => /^VENCIMIENTO SALDO \$/.test(l));
    if (i >= 0 && (m = L[i + 1].match(/^(.*?) \d{2} \w{3} \d{2} (\S+) (\S+)/))) { out.titular = m[1]; out.total_pesos = num(m[2]); out.total_dolares = num(m[3]) || 0; }
  } else if (banco === 'bbva') {
    out.cuenta = (T.match(/cuenta (\d{6,})/i) || [])[1] || '';
    const i = L.findIndex((l) => /^CIERRE ACTUAL VENCIMIENTO ACTUAL SALDO ACTUAL/.test(l));
    if (i >= 0) {
      const p = L[i + 1].split(' ');
      out.cierre = fechaInicio(p[0] + ' x')?.fecha; out.vencimiento = fechaInicio(p[1] + ' x')?.fecha;
      out.total_pesos = num(p[2]); out.total_dolares = num(p[3]) || 0;
    }
    const j = L.findIndex((l) => /PR[OÓ]XIMO CIERRE PR[OÓ]XIMO VENCIMIENTO/i.test(l));
    for (let k = j + 1; j >= 0 && k < j + 4 && k < L.length; k++) {
      const d = L[k].split(' ').map((x) => fechaInicio(x + ' x')?.fecha);
      if (d.length >= 4 && d.every(Boolean)) { out.prox_cierre = d[2]; out.prox_vencimiento = d[3]; break; }
    }
    const s = L.find((l) => /^SALDO ACTUAL /.test(l));
    if (out.total_pesos == null && s) { const v = amts(s); out.total_pesos = v[0]; out.total_dolares = v[1] || 0; }
  } else if (banco === 'mp') {
    out.cuenta = 'mercadopago'; out.marca = 'Mercado Pago';
    out.titular = ((T.match(/Este resumen pertenece a ([^,]+),/) || [])[1] || '').trim();
    const ref = opts.hoy || new Date();
    const fecha = (s) => { const x = s && s.match(/(\d{1,2}) de (\w+)/); if (!x) return null; const mm = mesNum(x[2]); return iso(anioCercano(mm, +x[1], ref), mm, +x[1]); };
    out.cierre = fecha((T.match(/Cierre actual (\d{1,2} de \w+)/) || [])[1]);
    out.vencimiento = fecha((T.match(/Vencimiento actual (\d{1,2} de \w+)/) || [])[1]);
    const pf = (s) => { const x = s && s.match(/(\d{1,2}) de (\w+)/); if (!x || !out.cierre) return null; const mm = mesNum(x[2]); const c = new Date(out.cierre + 'T12:00:00'); let y = c.getFullYear(); if (mm < c.getMonth() + 1) y++; return iso(y, mm, +x[1]); };
    out.prox_cierre = pf((T.match(/Cierre pr[oó]ximo (\d{1,2} de \w+)/i) || [])[1]);
    out.prox_vencimiento = pf((T.match(/Vencimiento pr[oó]ximo (\d{1,2} de \w+)/i) || [])[1]);
    const t = L.find((l) => /^Total a pagar \$/.test(l));
    if (t) { const v = amts(t); out.total_pesos = v[0]; }
    const u = t && t.match(/US\$ ([\d.]+,\d{2})/); out.total_dolares = u ? num(u[1]) : 0;
  } else {
    const t = L.find((l) => /TOTAL A PAGAR|SALDO ACTUAL|Total a pagar/i.test(l) && amts(l).length);
    if (t) out.total_pesos = amts(t)[0];
  }

  // detalle: líneas con fecha, agrupadas por titular según los "Total consumos de ..."
  const tot = {}; let pend = []; let sec = '';
  const refDet = out.cierre ? new Date(out.cierre + 'T12:00:00') : opts.hoy;
  for (const l of L) {
    if (/^DEBITOS AUTOMATICOS/i.test(l)) { sec = 'deb'; continue; }
    if (/^(CUOTA DEL MES|COMPRAS DEL MES|SUBTOTAL|Consumos\b)/i.test(l)) sec = '';
    const h = l.match(/Total Consumos de (.+?)\s+(-?[\d.]+,\d{2}-?)(?:\s*\*?\s+(-?[\d.]+,\d{2}-?))?/i);
    if (h) {
      const nombre = h[1].trim().toUpperCase();
      tot[nombre] = { nombre, pesos: num(h[2]), dolares: num(h[3]) || 0 };
      for (const c of pend) c.titular = nombre;
      pend = [];
      continue;
    }
    const f = fechaInicio(l, refDet);
    if (!f) continue;
    const c = consumo(f.resto, sec !== 'deb');
    if (!c || !c.concepto || NO_CONSUMO.test(c.concepto)) continue;
    c.fecha = f.fecha; c.titular = null;
    out.consumos.push(c); pend.push(c);
  }
  if (!out.titular && Object.keys(tot).length === 1) out.titular = Object.keys(tot)[0];
  const tit = (out.titular || '').toUpperCase();
  for (const c of out.consumos) if (!c.titular) c.titular = tit;
  out.titulares = Object.values(tot);
  if (!out.titulares.length && tit) {
    const s = out.consumos.filter((c) => !c.dolar).reduce((a, c) => a + c.monto, 0);
    out.titulares = [{ nombre: tit, pesos: Math.round(s * 100) / 100, dolares: 0 }];
  }
  // devoluciones: una línea negativa del mismo comercio que anula una cuota
  for (const n of out.consumos.filter((c) => c.monto < 0)) {
    const p = out.consumos.find((c) => c !== n && !c.devuelta && c.monto > 0 && c.concepto === n.concepto && Math.abs(c.monto + n.monto) < 0.02);
    if (p) { p.devuelta = true; n.devuelta = true; }
  }
  return out;
}

// ¿el titular es uno de ustedes? compara con los nombres de los miembros (Elias, Dana)
export function esNuestro(nombre, miembros) {
  const w = sinTildes(String(nombre || '')).toUpperCase().split(/[^A-Z]+/);
  return miembros.some((x) => w.includes(sinTildes(x).toUpperCase()));
}
