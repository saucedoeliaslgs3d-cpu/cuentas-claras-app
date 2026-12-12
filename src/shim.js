// Reemplaza la API de datos de Claude (claude.use('db'|'user'|'sample')) por Supabase,
// así el código de la página queda igual que en el artifact.
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { leer, esNuestro } from './lector.js';
import { lineasDePdf } from './pdftexto.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'cc-auth' },
});

const CACHE = 'cc-cache-v1';
const loadCache = () => { try { return JSON.parse(localStorage.getItem(CACHE)) || {}; } catch { return {}; } };
const store = loadCache(); // { col: { id: data } }
let cacheTimer = null;
const saveCache = () => { clearTimeout(cacheTimer); cacheTimer = setTimeout(() => { try { localStorage.setItem(CACHE, JSON.stringify(store)); } catch {} }, 300); };

const listeners = {}; // col -> [{cb, err}]
const snap = (col, fromCache) => ({
  docs: Object.entries(store[col] || {}).map(([id, data]) => ({ id, data: () => data })),
  metadata: { fromCache },
});
const emit = (col, fromCache = false) => { for (const l of listeners[col] || []) { try { l.cb(snap(col, fromCache)); } catch (e) { console.error(e); } } };
const errOf = (e, code) => ({ code: code || (e && (e.code || e.status)) || 'error', message: (e && e.message) || String(e) });

async function fetchCol(col) {
  const all = {};
  let from = 0;
  for (;;) {
    const { data, error } = await sb.from('cc_docs').select('id,data').eq('col', col).range(from, from + 999);
    if (error) throw errOf(error);
    for (const r of data) all[r.id] = r.data;
    if (data.length < 1000) break;
    from += 1000;
  }
  store[col] = all; saveCache(); emit(col);
}

let channel = null;
function ensureRealtime() {
  if (channel) return;
  channel = sb.channel('cc-docs-cambios')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cc_docs' }, (p) => {
      const row = p.eventType === 'DELETE' ? p.old : p.new;
      if (!row || !row.col || !row.id) { refetchAll(); return; }
      store[row.col] ??= {};
      if (p.eventType === 'DELETE') delete store[row.col][row.id];
      else store[row.col][row.id] = row.data;
      saveCache(); emit(row.col);
    })
    .subscribe((status) => { if (status === 'SUBSCRIBED') refetchAll(); });
}
const refetchAll = () => Promise.all(Object.keys(listeners).map((c) => fetchCol(c).catch((e) => { for (const l of listeners[c] || []) l.err && l.err(e); })));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refetchAll(); });

const split = (path) => { const i = path.indexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; };
const db = {
  collection(col) {
    return {
      onSnapshot(cb, err) {
        (listeners[col] ??= []).push({ cb, err });
        if (store[col]) cb(snap(col, true));
        fetchCol(col).catch((e) => err && err(e));
        ensureRealtime();
        return () => { listeners[col] = (listeners[col] || []).filter((l) => l.cb !== cb); };
      },
    };
  },
  doc(path) {
    const [col, id] = split(path);
    return {
      async set(data) {
        const { error } = await sb.from('cc_docs').upsert({ col, id, data, updated_at: new Date().toISOString() });
        if (error) throw errOf(error);
        (store[col] ??= {})[id] = data; saveCache(); emit(col);
      },
      async delete() {
        const { error } = await sb.from('cc_docs').delete().eq('col', col).eq('id', id);
        if (error) throw errOf(error);
        if (store[col]) delete store[col][id]; saveCache(); emit(col);
      },
    };
  },
};

let session = null;
let miembros = [];
let yo = null; // nombre del miembro (cc_miembros), sirve de id en "por"
const user = {
  async id() { return yo; },
  async can() { return true; },
  async profiles(ids) {
    const out = {}; for (const i of ids || []) if (i) out[i] = { name: /^u_/.test(i) ? 'Elias' : i };
    return out;
  },
};

// ---------- entrada ----------
const $ = (s) => document.querySelector(s);
function loginUI() {
  return new Promise((resolve) => {
    const box = $('#login'); box.hidden = false;
    let modo = 'entrar';
    const pinta = () => {
      $('#lgTit').textContent = modo === 'entrar' ? 'Entrar' : 'Crear tu cuenta';
      $('#lgNomW').hidden = true;
      $('#lgOk').textContent = modo === 'entrar' ? 'Entrar' : 'Crear cuenta';
      $('#lgAlt').textContent = modo === 'entrar' ? 'Es la primera vez: crear mi cuenta' : 'Ya tengo cuenta: entrar';
      $('#lgPass').autocomplete = modo === 'entrar' ? 'current-password' : 'new-password';
      $('#lgErr').textContent = '';
    };
    pinta();
    $('#lgAlt').onclick = () => { modo = modo === 'entrar' ? 'crear' : 'entrar'; pinta(); };
    $('#lgForm').onsubmit = async (e) => {
      e.preventDefault();
      const email = $('#lgMail').value.trim().toLowerCase(), password = $('#lgPass').value;
      const b = $('#lgOk'); b.disabled = true; const t = b.textContent; b.textContent = 'Un momento…'; $('#lgErr').textContent = '';
      try {
        if (modo === 'crear') {
          if (password.length < 8) throw { message: 'La contraseña tiene que tener al menos 8 caracteres.' };
          const r = await fetch(SUPABASE_URL + '/functions/v1/cc-registrar', {
            method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
            body: JSON.stringify({ email, password }),
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw { message: j.error || 'No se pudo crear la cuenta.' };
        }
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw { message: /invalid/i.test(error.message) ? 'El mail o la contraseña no coinciden.' : error.message };
        $('#lgPass').value = '';
        box.hidden = true; resolve(data.session);
      } catch (err) {
        $('#lgErr').textContent = (err && err.message) || 'No se pudo entrar. Revisá la conexión.';
      } finally { b.disabled = false; b.textContent = t; if (!box.hidden) pinta(); }
    };
  });
}

async function ready() {
  const { data } = await sb.auth.getSession();
  session = data.session;
  if (!session) {
    // sin sesión: si hay datos guardados igual no se muestran hasta entrar
    session = await loginUI();
  }
  sb.auth.onAuthStateChange((ev, s) => { if (s) session = s; if (ev === 'SIGNED_OUT') { localStorage.removeItem(CACHE); location.reload(); } });
  const mail = (session.user.email || '').toLowerCase();
  const { data: m } = await sb.from('cc_miembros').select('nombre').eq('email', mail).maybeSingle();
  if (!m) {
    const st = $('#status'); st.hidden = false;
    st.textContent = 'Tu usuario no tiene acceso a estos datos. Pedile a Elias que lo revise.';
  } else yo = m.nombre;
  const { data: ms } = await sb.from('cc_miembros').select('nombre');
  miembros = (ms || []).map((x) => x.nombre).filter(Boolean);
  return true;
}
const listo = ready();

window.claude = {
  async use(name) {
    await listo;
    if (name === 'db') return db;
    if (name === 'user') return user;
    return null; // 'sample' (leer resúmenes con Claude) no está en la app propia
  },
};
window.ccSalir = async () => { await sb.auth.signOut(); };

// lector de PDF: pdf.js se carga recién cuando hace falta, desde los archivos de la app
let pdfP = null;
const pdfjs = () => pdfP ??= new Promise((ok, ko) => {
  const sc = document.createElement('script'); sc.src = 'pdfjs/pdf.min.js';
  sc.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdfjs/pdf.worker.min.js'; ok(window.pdfjsLib); };
  sc.onerror = () => { pdfP = null; ko(new Error('No se pudo cargar el lector de PDF.')); };
  document.head.appendChild(sc);
});
window.ccLector = {
  lineas: async (data) => lineasDePdf(await pdfjs(), data),
  leer: (lineas) => leer(lineas),
  esNuestro,
  miembros: () => miembros,
};
