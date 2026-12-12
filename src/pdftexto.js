// Saca el texto de un PDF como lista de líneas (agrupa por altura y ordena de izquierda a derecha).
export async function lineasDePdf(lib, data, maxPag = 12) {
  const doc = await lib.getDocument({ data, isEvalSupported: false }).promise;
  const out = [];
  for (let i = 1; i <= Math.min(doc.numPages, maxPag); i++) {
    const pg = await doc.getPage(i);
    const tc = await pg.getTextContent();
    const its = tc.items.filter((it) => it.str && it.str.trim()).map((it) => ({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0 }));
    its.sort((a, b) => b.y - a.y || a.x - b.x);
    const filas = [];
    for (const it of its) {
      const f = filas.find((r) => Math.abs(r.y - it.y) <= 2.5);
      if (f) f.its.push(it); else filas.push({ y: it.y, its: [it] });
    }
    filas.sort((a, b) => b.y - a.y);
    for (const f of filas) {
      f.its.sort((a, b) => a.x - b.x);
      let line = '', fin = null;
      for (const it of f.its) {
        if (line && fin !== null && it.x - fin > 1.5 && !line.endsWith(' ') && !it.s.startsWith(' ')) line += ' ';
        line += it.s; fin = it.x + it.w;
      }
      out.push(line.replace(/\s+/g, ' ').trim());
    }
    out.push('');
  }
  return out;
}
