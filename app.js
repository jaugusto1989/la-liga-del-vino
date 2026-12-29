/* La Liga del Vino · mostrador, stock y caja (etapa 1) */
new Image().src = 'logo.png'; document.fonts && document.fonts.load('400 12px "Roboto Mono"') && document.fonts.load('700 12px "Roboto Mono"');   // precarga para que salga en la impresión directa
const sb = supabase.createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_KEY);
const $ = s => document.querySelector(s);
const fmt = n => '$' + Math.round(+n || 0).toLocaleString('es-AR');
const fecha = d => new Date(d).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });
const hora = d => new Date(d).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = v => +String(v ?? '').replace(/[^\d,]/g, '').replace(',', '.') || 0;  // "40.000" -> 40000
const dec = v => +String(v ?? '').replace(',', '.') || 0;                            // "12,5" -> 12.5
const pctTxt = (p, c) => c ? ((p - c) / c * 100).toFixed(1).replace('.', ',') + '%' : '—';

function traducir(m) {
  if (/should be different from the old password/i.test(m)) return 'Esa ya es tu contraseña actual. Si querés cambiarla, elegí una distinta.';
  if (/Invalid login/i.test(m)) return 'Mail o contraseña incorrectos.';
  if (/Email not confirmed/i.test(m)) return 'Todavía no confirmaste tu mail. Revisá tu casilla.';
  if (/duplicate key.*codigo_barras/i.test(m)) return 'Ya hay un producto con ese código de barras.';
  if (/duplicate key/i.test(m)) return 'Ya existe un registro con ese nombre o código.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'No hay conexión con el servidor. Revisá internet y probá de nuevo.';
  return m;
}
async function q(p) { const { data, error } = await p; if (error) throw new Error(traducir(error.message)); return data; }

let U = null, D = {}, tab = 'vender', msg = null, busy = false;
let cart = [], pagos = [], cliente = '', qtxt = '', desc = { t: '%', v: '' }, bonif = false, retiro = false, motivo = '';
let ce = null, lastTicket = null;
const dueno = () => U && U.rol === 'dueno';
const sinT = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const medio = id => (D.medios || []).find(m => m.id === id) || { nombre: '—' };
const toast = (t, k = 'ok') => { msg = [k, t]; render(); };

/* ---------------- SESIÓN ---------------- */
// Si la base no responde (por ejemplo, Supabase pausó el proyecto por inactividad), avisa en vez de quedar en «Cargando…»
const aviso = setTimeout(() => { $('#app').innerHTML = `<div class="login panel"><h1>No responde la base de datos</h1><p>El sistema no puede conectarse con Supabase. Lo más común es que el proyecto se haya pausado por falta de uso.</p><p>Entrá a <b>supabase.com</b>, abrí el proyecto y tocá <b>Restore project</b>. En unos minutos volvé a abrir esta página.</p><button class="btn primary" onclick="location.reload()">Reintentar</button></div>`; }, 15000);
async function iniciar() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return pantallaLogin();
  try {
    U = await q(sb.from('usuarios').select('*').eq('id', data.session.user.id).single());
  } catch (e) { return pantallaLogin('No encontré tu usuario. Probá cerrar sesión y volver a entrar.'); }
  if (!U.activo) return pantallaPendiente();
  await cargar();
  clearTimeout(aviso);
  render();
}
function pantallaLogin(err) {
  clearTimeout(aviso);
  $('#hdr').hidden = true;
  $('#app').innerHTML = `<form class="login panel" id="flogin">
    <h1>La Liga del Vino</h1>
    <div><label for="lm">Mail</label><input id="lm" type="email" autocomplete="username" required></div>
    <div><label for="lp">Contraseña</label><input id="lp" type="password" autocomplete="current-password" required minlength="6"></div>
    <div id="lnWrap" hidden><label for="ln">Tu nombre</label><input id="ln"></div>
    ${err ? `<div class="msg bad">${esc(err)}</div>` : ''}
    <button class="btn primary big" id="lbtn">Entrar</button>
    <button type="button" class="link" data-act="modoAlta">Crear una cuenta nueva</button>
  </form>`;
  $('#flogin').onsubmit = async e => {
    e.preventDefault();
    const alta = !$('#lnWrap').hidden, email = $('#lm').value.trim(), password = $('#lp').value;
    try {
      if (alta) {
        await q(sb.auth.signUp({ email, password, options: { data: { nombre: $('#ln').value.trim() } } }));
        $('#app').innerHTML = `<div class="login panel"><h1>Cuenta creada</h1><p>Te mandamos un mail para confirmar la cuenta. Después, entrá con tu mail y contraseña.</p><p class="muted">Si no sos el primer usuario, el dueño tiene que habilitarte desde Ajustes.</p><button class="btn primary" data-act="salir">Volver al inicio</button></div>`;
      } else {
        await q(sb.auth.signInWithPassword({ email, password }));
        iniciar();
      }
    } catch (er) { pantallaLogin(er.message); }
  };
}
function pantallaPendiente() {
  clearTimeout(aviso);
  $('#hdr').hidden = true;
  $('#app').innerHTML = `<div class="login panel"><h1>Falta la aprobación</h1><p>Tu usuario está creado, pero el dueño todavía no lo habilitó. Avisale para que lo active desde Ajustes → Usuarios.</p><button class="btn" data-act="salir">Cerrar sesión</button></div>`;
}

/* ---------------- DATOS ---------------- */
async function cargar() {
  [D.config, D.catalogo, D.promos, D.medios, D.clientes, D.caja] = await Promise.all([
    q(sb.from('config').select('*').single()),
    q(sb.from('catalogo').select('*').order('nombre')),
    q(sb.from('promociones_catalogo').select('*').order('nombre')),
    q(sb.from('medios_pago').select('*').eq('activo', true).order('orden')),
    q(sb.from('clientes_saldo').select('*').order('nombre')),
    q(sb.from('cajas').select('*').eq('estado', 'abierta').maybeSingle())
  ]);
  if (dueno()) {
    [D.productos, D.perfiles, D.rubros, D.cierres, D.usuarios] = await Promise.all([
      q(sb.from('productos_detalle').select('*').eq('activo', true).order('nombre')),
      q(sb.from('perfiles_ganancia').select('*').order('porcentaje')),
      q(sb.from('rubros').select('*').order('nombre')),
      q(sb.from('cajas').select('*').eq('estado', 'cerrada').order('cierre', { ascending: false }).limit(30)),
      q(sb.from('usuarios').select('*').order('creado')),
      q(sb.from('proveedores').select('*').eq('activo', true).order('nombre'))
    ]).then(r => (D.proveedores = r.pop(), r));
  }
  await cargarCaja();
}
async function cargarCaja() {
  if (!D.caja) { D.ventas = []; D.movs = []; D.resumen = []; return; }
  [D.ventas, D.movs, D.resumen] = await Promise.all([
    q(sb.from('ventas').select('*,venta_items(*),venta_pagos(*)').eq('caja_id', D.caja.id).order('numero', { ascending: false })),
    q(sb.from('caja_movimientos').select('*').eq('caja_id', D.caja.id).order('fecha')),
    q(sb.rpc('resumen_caja'))
  ]);
}

/* ---------------- RENDER ---------------- */
const TABS = [['vender', 'Vender'], ['tickets', 'Tickets del día'], ['caja', 'Caja del día'], ['cajas', 'Cajas', 1], ['productos', 'Productos'],
  ['promos', 'Promociones', 1], ['compras', 'Compras', 1], ['clientes', 'Cuentas corrientes'], ['perfiles', 'Perfiles de ganancia', 1], ['ajustes', 'Ajustes', 1]];
const SIMPLE = ['vender', 'tickets', 'caja', 'clientes'];
let avanzado = (() => { try { return localStorage.getItem('llv_avanzado') === '1'; } catch { return false; } })();
function toggleAvanzado() {
  avanzado = !avanzado; try { localStorage.setItem('llv_avanzado', avanzado ? '1' : '0'); } catch {}
  if (!avanzado && !SIMPLE.includes(tab)) tab = 'vender';
  render(); toast(avanzado ? 'Menú completo' : 'Menú simple', 'ok');
}
function render() {
  if (!U) return;
  $('#hdr').hidden = false;
  $('#marca').firstChild.textContent = D.config.nombre_local;
  $('#rolTxt').textContent = `${U.nombre} · ${dueno() ? 'Dueño' : 'Vendedor'}`;
  $('#tabs').innerHTML = TABS.filter(t => (!t[2] || dueno()) && (avanzado || SIMPLE.includes(t[0]))).map(([k, n]) => `<button data-tab="${k}" aria-current="${tab === k}">${n}</button>`).join('');
  $('#status').innerHTML = (D.caja ? `<span class="pill ok">Caja abierta</span> desde ${hora(D.caja.apertura)}` : `<span class="pill bad">Caja cerrada</span>`)
    + ` <button class="link" data-act="clave">Cambiar contraseña</button> <button class="link" data-act="salir">Salir</button>`;
  const bajos = D.catalogo.filter(p => p.stock_bajo);
  const banner = bajos.length ? `<div class="banner"><b>Stock bajo:</b> ${bajos.map(p => `${esc(p.nombre)} (${p.stock})`).join(' · ')}</div>` : '';
  const top = msg ? `<div class="msg ${msg[0]} topmsg">${esc(msg[1])}</div>` : '';
  $('#app').innerHTML = banner + top + ({ vender, tickets, caja, cajas, productos, promos, clientes, perfiles, ajustes, ingreso, proveedores, compras })[tab]();
  if (tab === 'vender' && !$('#dlg').open) { const i = $('#scan'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}
function dlg(html) { $('#dlgBody').oninput = null; $('#dlgBody').innerHTML = html; if (!$('#dlg').open) $('#dlg').showModal(); }

/* ---------------- VENDER ---------------- */
const prodC = id => D.catalogo.find(p => p.id === id);
const promo = id => D.promos.find(c => c.id === id);
const precioL = l => l.k === 'c' ? +promo(l.id).precio : +prodC(l.id).precio;
const nombreL = l => l.k === 'c' ? promo(l.id).nombre : prodC(l.id).nombre;
function demanda(cs) {
  const d = {};
  cs.forEach(l => { if (l.k === 'c') promo(l.id).items.forEach(i => d[i.producto_id] = (d[i.producto_id] || 0) + i.cantidad * l.q); else d[l.id] = (d[l.id] || 0) + l.q; });
  return d;
}
const subtotal = () => cart.reduce((s, l) => s + precioL(l) * l.q, 0);
function descuento() { const sub = subtotal(), v = dec(desc.v); return Math.max(0, Math.min(sub, Math.round(desc.t === '%' ? sub * v / 100 : money(desc.v)))); }
const totalCart = () => bonif || retiro ? 0 : subtotal() - descuento();
function buscar(t) {
  t = sinT(t);
  return [...D.promos.filter(c => sinT(c.nombre).includes(t)).map(c => ({ k: 'c', id: c.id, n: c.nombre, pr: c.precio, st: c.disponibles })),
    ...D.catalogo.filter(p => sinT(p.nombre).includes(t)).map(p => ({ k: 'p', id: p.id, n: p.nombre, pr: p.precio, st: p.stock }))];
}
function agregar(k, id) {
  const nc = cart.map(l => ({ ...l })), l = nc.find(l => l.k === k && l.id === id);
  l ? l.q++ : nc.push({ k, id, q: 1 });
  const d = demanda(nc), falta = !D.config.vender_sin_stock && Object.keys(d).find(pid => d[pid] > (prodC(pid)?.stock ?? 0));
  if (falta) { msg = ['bad', `No hay stock suficiente de ${prodC(falta)?.nombre || 'un producto'} (quedan ${prodC(falta)?.stock ?? 0}).`]; return; }
  cart = nc; msg = null; qtxt = '';
}
function vender() {
  const sub = subtotal(), dsc = bonif || retiro ? 0 : descuento(), tot = totalCart();
  const sug = qtxt && !/^\d{6,}$/.test(qtxt) ? buscar(qtxt).slice(0, 8) : [];
  if (!pagos.length) pagos = [{ m: '', monto: '' }];
  const pagado = pagos.reduce((s, x) => s + money(x.monto), 0), resta = tot - pagado;
  const usaCC = pagos.some(x => medio(x.m).es_cuenta_corriente);
  const rows = cart.map(l => `<tr><td>${esc(nombreL(l))}${l.k === 'c' ? ' <span class="pill ok">Promo</span><div class="muted">' + promo(l.id).items.map(i => i.cantidad + '× ' + esc(i.nombre)).join(' + ') + '</div>' : '<div class="muted">' + esc(prodC(l.id).codigo_barras || '') + '</div>'}</td>
    <td><span class="qty"><button data-act="menos" data-k="${l.k}" data-id="${l.id}" aria-label="Restar">−</button><span class="num">${l.q}</span><button data-act="mas" data-k="${l.k}" data-id="${l.id}" aria-label="Sumar">+</button></span></td>
    <td class="r num">${fmt(precioL(l))}</td><td class="r num">${fmt(precioL(l) * l.q)}</td>
    <td class="r"><button class="link" data-act="quitar" data-k="${l.k}" data-id="${l.id}">Quitar</button></td></tr>`).join('');
  return `<div class="grid2">
  <section class="panel stack">
    <div><label for="scan">Escaneá el código o escribí el nombre</label>
    <input id="scan" class="scan" autocomplete="off" value="${esc(qtxt)}" placeholder="Código de barras, nombre o promo">
    ${sug.length ? `<ul class="sugs">${sug.map(s => `<li data-act="add" data-k="${s.k}" data-id="${s.id}"><span>${esc(s.n)}${s.k === 'c' ? ' <span class="pill ok">Promo</span>' : ''}</span><span class="num">${fmt(s.pr)} · stock ${s.st}</span></li>`).join('')}</ul>` : ''}</div>
    <div class="tablewrap">${cart.length ? `<table><thead><tr><th>Producto</th><th>Cant.</th><th class="r">Unit.</th><th class="r">Subtotal</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : `<div class="empty">Todavía no hay productos en esta venta.</div>`}</div>
    ${cart.length ? `<div class="row" style="justify-content:space-between"><button class="link" data-act="vaciar">Vaciar venta</button><button class="link" data-act="presup">Imprimir presupuesto</button></div>` : ''}
  </section>
  <aside class="panel stack">
    <div class="sumline"><span>Subtotal</span><span class="num">${fmt(sub)}</span></div>
    ${dsc ? `<div class="sumline good"><span>Descuento${desc.t === '%' ? ' ' + esc(desc.v) + '%' : ''}</span><span class="num">−${fmt(dsc)}</span></div>` : ''}
    <div class="total"><span>${retiro ? 'Retiro' : bonif ? 'Bonificado' : 'Total'}</span><b class="num">${fmt(tot)}</b></div>
    ${retiro ? '' : `<label class="check"><input type="checkbox" id="bonif" ${bonif ? 'checked' : ''}> Bonificar esta venta (regalo o atención)</label>`}
    ${!bonif ? `<label class="check"><input type="checkbox" id="retiro" ${retiro ? 'checked' : ''}> Retiro de mercadería (uso propio)</label>` : ''}
    ${retiro ? `<div><label for="motivo">Detalle (opcional)</label><input id="motivo" value="${esc(motivo)}" placeholder="Ej.: para la casa"></div>
    <p class="muted" style="margin:0">Descuenta el stock y nada más: no pasa por la caja ni genera ticket.</p>
    <button class="btn primary big" data-act="retirar" ${cart.length && !busy ? '' : 'disabled'}>${busy ? 'Registrando…' : 'Registrar retiro'}</button>` : bonif ? `<div><label for="motivo">Motivo o a quién fue</label><input id="motivo" value="${esc(motivo)}" placeholder="Ej.: regalo de cumpleaños para Juan"></div>
    <p class="muted" style="margin:0">Descuenta el stock y registra el costo de la mercadería. No entra plata a la caja.</p>
    <button class="btn primary big" data-act="cobrar" ${cart.length && !busy ? '' : 'disabled'}>${busy ? 'Registrando…' : 'Registrar bonificación'}</button>` : `
    <div><label for="dv">Descuento</label><div class="row" style="flex-wrap:nowrap"><select id="dt" style="flex:0;min-width:64px" aria-label="Tipo de descuento"><option value="%" ${desc.t === '%' ? 'selected' : ''}>%</option><option value="$" ${desc.t === '$' ? 'selected' : ''}>$</option></select><input id="dv" class="num" inputmode="decimal" value="${esc(desc.v)}" placeholder="0" style="min-width:60px">${[10, 15].map(x => `<button class="btn" style="flex:none;min-width:0;padding:8px 10px" data-act="dq" data-v="${x}">${x}%</button>`).join('')}</div></div>
    <h2>Cobro</h2>
    ${pagos.map((x, i) => `<div class="row"><div><label for="pm${i}">Medio</label><select id="pm${i}" data-pago="m" data-i="${i}"${x.m ? '' : ' class="falta"'}><option value="" ${x.m ? '' : 'selected'} disabled>Elegí la forma de pago…</option>${D.medios.map(m => `<option value="${m.id}" ${m.id === x.m ? 'selected' : ''}>${esc(m.nombre)}</option>`).join('')}</select></div>
      <div><label for="pa${i}">Monto</label><input id="pa${i}" class="num" inputmode="numeric" data-pago="monto" data-i="${i}" value="${esc(x.monto)}" placeholder="${Math.max(resta + money(x.monto), 0)}"></div>
      ${pagos.length > 1 ? `<button class="link" style="flex:0" data-act="delpago" data-i="${i}">Quitar</button>` : ''}</div>`).join('')}
    <button class="link" style="align-self:start" data-act="addpago">+ Dividir el pago en otro medio</button>
    ${usaCC ? `<div><label for="cli">Cliente de cuenta corriente</label><select id="cli"><option value="">Elegí un cliente</option>${D.clientes.map(c => `<option value="${c.id}" ${c.id === cliente ? 'selected' : ''}>${esc(c.nombre)} · debe ${fmt(c.saldo)}</option>`).join('')}</select></div>` : ''}
    <div class="muted num">${pagado === 0 ? 'Si dejás el monto vacío, se cobra todo con ese medio.' : resta > 0 ? `Falta cobrar ${fmt(resta)}` : resta < 0 ? `Vuelto: ${fmt(-resta)}` : 'Pago completo'}</div>
    <button class="btn primary big" data-act="cobrar" ${cart.length && !busy ? '' : 'disabled'}>${busy ? 'Registrando…' : 'Cobrar ' + fmt(tot)}</button>`}
    ${!D.caja && !retiro ? `<div class="msg bad">La caja está cerrada. Abrila en «Caja del día» para poder vender.</div>` : ''}
  </aside></div>`;
}
async function retirar() {
  if (busy || !cart.length) return;
  const q2 = new Map();
  cart.forEach(l => l.k === 'c' ? promo(l.id).items.forEach(i => q2.set(i.producto_id, (q2.get(i.producto_id) || 0) + i.cantidad * l.q)) : q2.set(l.id, (q2.get(l.id) || 0) + l.q));
  const nota = 'Retiro uso propio' + (motivo.trim() ? ': ' + motivo.trim() : '');
  busy = true; render();
  try {
    const u = await q(sb.rpc('retirar_mercaderia', { p_items: [...q2].map(([producto_id, cantidad]) => ({ producto_id, cantidad })), p_nota: nota }));
    cart = []; retiro = false; motivo = '';
    msg = ['ok', `Retiro registrado: ${u} ${u === 1 ? 'unidad' : 'unidades'} descontadas del stock.`];
    await cargar(); busy = false; render();
  } catch (e) { busy = false; await cargar().catch(() => {}); toast(e.message, 'bad'); }
}
async function cobrar() {
  if (busy) return;
  if (!D.caja) return toast('Abrí la caja antes de cobrar.', 'bad');
  const tot = totalCart();
  let ps = [], vuelto = 0;
  if (bonif) { if (!motivo.trim()) return toast('Escribí el motivo de la bonificación.', 'bad'); }
  else {
    ps = pagos.map(x => ({ m: x.m, monto: money(x.monto) }));
    if (ps.length === 1 && !ps[0].monto) ps[0].monto = tot;
    if (ps.some(x => !x.m && (x.monto > 0 || ps.length === 1))) { toast('Elegí la forma de pago antes de cobrar.', 'bad'); const sl = $('[data-pago="m"].falta'); if (sl) sl.focus(); return; }
    ps = ps.filter(x => x.m);
    const pagado = ps.reduce((s, x) => s + x.monto, 0);
    if (pagado < tot - 0.5) return toast(`Falta cobrar ${fmt(tot - pagado)}.`, 'bad');
    vuelto = Math.round(pagado - tot);
    if (vuelto > 0) { const ef = ps.find(x => medio(x.m).es_efectivo); if (!ef || ef.monto < vuelto) return toast('El monto supera el total y no hay efectivo para dar vuelto.', 'bad'); ef.monto -= vuelto; }
    if (ps.some(x => medio(x.m).es_cuenta_corriente && x.monto > 0) && !cliente) return toast('Elegí el cliente de la cuenta corriente.', 'bad');
  }
  const items = cart.map(l => ({ n: nombreL(l), q: l.q, pu: precioL(l) }));
  const payload = {
    id: crypto.randomUUID(), cliente_id: cliente || null, bonificada: bonif, bonificacion_motivo: motivo.trim(),
    descuento_tipo: !bonif && descuento() ? desc.t : null, descuento_valor: !bonif && descuento() ? (desc.t === '%' ? dec(desc.v) : money(desc.v)) : null,
    items: cart.map(l => l.k === 'c' ? { promocion_id: l.id, cantidad: l.q } : { producto_id: l.id, cantidad: l.q }),
    pagos: ps.filter(x => x.monto > 0).map(x => ({ medio_pago_id: x.m, monto: x.monto }))
  };
  busy = true; render();
  try {
    const v = await q(sb.rpc('registrar_venta', { p: payload }));
    const cli = D.clientes.find(c => c.id === cliente);
    lastTicket = { ...v, items, pagos: payload.pagos, vuelto, cliente: cli?.nombre };
    cart = []; pagos = []; cliente = ''; desc = { t: '%', v: '' }; bonif = false; motivo = '';
    msg = ['ok', v.bonificada ? `Bonificación registrada (costo ${fmt(v.costo_total)}).` : `Venta #${v.numero} registrada por ${fmt(v.total)}.`];
    await cargar();
    busy = false; render(); ticket(lastTicket);
  } catch (e) { busy = false; await cargar().catch(() => {}); toast(e.message, 'bad'); }
}
function tkNom(n) {
  let t = String(n || '').replace(/\s+/g, ' ').trim(), m = t.match(/\s+(?:x\s*)?(\d+[.,]?\d*\s*(?:ml|cc|cl|lts?|l|kg|g)|x\s*\d+)$/i), tam = '';
  if (m) { tam = m[1].replace(/^x\s*/i, 'x'); t = t.slice(0, m.index); }
  return `<div class="tn"><span>${esc(t)}</span>${tam ? `<span>${esc(tam)}</span>` : ''}</div>`;
}
function ticketHTML(v) {
  return `<div class="c"><img src="logo.png" alt="${esc(D.config.nombre_local)}" class="tlogo">${fecha(v.fecha)} ${hora(v.fecha)} · #${v.numero}</div><hr>
  ${v.items.map(i => `${tkNom(i.n)}<div class="l"><span>${i.q} x ${fmt(i.pu)}</span><span>${fmt(i.q * i.pu)}</span></div>`).join('')}<hr>
  ${+v.descuento ? `<div class="l"><span>Subtotal</span><span>${fmt(v.subtotal)}</span></div><div class="l"><span>Descuento</span><span>-${fmt(v.descuento)}</span></div>` : ''}
  <div class="l"><b>TOTAL</b><b>${fmt(v.total)}</b></div>
  ${v.anulada ? '<div class="c"><b>*** ANULADO ***</b></div>' : ''}${v.bonificada ? '<div>BONIFICADO</div>' : ''}
  ${(v.pagos || []).map(p => `<div class="l"><span>${esc(medio(p.medio_pago_id).nombre)}</span><span>${fmt(p.monto)}</span></div>`).join('')}
  ${v.vuelto ? `<div class="l"><span>Vuelto</span><span>${fmt(v.vuelto)}</span></div>` : ''}
  ${v.cliente ? `<div>Cta. cte.: ${esc(v.cliente)}</div>` : ''}<hr><div class="c">No válido como factura<br>${esc(D.config.pie_ticket)}</div>`;
}
function ticket(v) {
  lastTicket = v;
  dlg(`<h2>Ticket #${v.numero}</h2><div class="ticket">${ticketHTML(v)}</div>
  <div class="row"><button class="btn" data-act="cerrardlg">Listo</button><button class="btn primary" data-act="imprimir">Imprimir</button></div>`);
  $('#dlgBody [data-act="imprimir"]').focus();
}
const ventaTicket = v => ({ ...v, items: v.venta_items.map(i => ({ n: i.descripcion, q: i.cantidad, pu: i.precio_unitario })), pagos: v.venta_pagos, cliente: D.clientes.find(c => c.id === v.cliente_id)?.nombre });

/* ---------------- TICKETS ---------------- */
let tkCaja = '', tkVentas = [];
const tkLista = () => tkCaja ? tkVentas : D.ventas;
function tickets() {
  const sel = dueno() && (D.cierres || []).length ? `<div style="max-width:340px"><label for="tk_c">Ver tickets de</label><select id="tk_c"><option value="">${D.caja ? 'Caja abierta (hoy)' : 'Elegí una caja'}</option>${D.cierres.map(c => `<option value="${c.id}" ${c.id === tkCaja ? 'selected' : ''}>Caja cerrada el ${fecha(c.cierre)} ${hora(c.cierre)}</option>`).join('')}</select></div>` : '';
  if (!D.caja && !tkCaja) return `<section class="panel stack" style="max-width:960px">${sel}<div class="empty">La caja está cerrada. Los tickets del día aparecen cuando la abrís y empezás a vender.${sel ? ' Para ver los de días anteriores, elegí la caja arriba.' : ''}</div></section>`;
  const puede = !tkCaja && (dueno() || D.config.vendedor_puede_anular), lista = tkLista();
  return `<section class="panel stack" style="max-width:960px"><h2>${tkCaja ? 'Tickets de una caja cerrada' : 'Tickets del día'}</h2>${sel}
  ${tkCaja ? `<div class="muted">${lista.length} tickets · total ${fmt(lista.filter(v => !v.anulada).reduce((t, v) => t + +v.total, 0))}</div>` : `<p class="muted" style="margin:0">Anular un ticket devuelve el stock, saca la plata de la caja y, si fue a cuenta corriente, se lo descuenta al cliente. Queda marcado como anulado con su motivo.${puede ? '' : ' Para anular, pedíselo al dueño.'}</p>`}
  ${lista.length ? `<div class="tablewrap"><table><thead><tr><th>#</th><th>Hora</th><th>Detalle</th><th>Cobro</th><th class="r">Total</th><th></th></tr></thead><tbody>
  ${lista.map(v => `<tr${v.anulada ? ' class="anul"' : ''}><td class="num">${v.numero}</td><td class="num">${tkCaja ? fecha(v.fecha) + ' ' : ''}${hora(v.fecha)}</td><td>${v.venta_items.map(i => i.cantidad + '× ' + esc(i.descripcion)).join(', ')}${v.anulada ? `<div><span class="pill bad">Anulado</span> <span class="muted">${esc(v.anulada_motivo)}</span></div>` : v.bonificada ? `<div><span class="pill warn">Bonificado</span> <span class="muted">${esc(v.bonificacion_motivo)}</span></div>` : ''}</td>
  <td class="muted">${v.bonificada ? '—' : v.venta_pagos.map(p => esc(medio(p.medio_pago_id).nombre)).join(' + ')}</td><td class="r num">${fmt(v.total)}</td>
  <td class="r" style="white-space:nowrap"><button class="link" data-act="vert" data-id="${v.id}">Ver</button>${dueno() && !v.anulada && !v.bonificada && v.venta_pagos.length ? `<button class="link" data-act="vmedio" data-id="${v.id}">Medio de pago</button>` : ''}${!v.anulada && puede ? `<button class="link" data-act="anular" data-id="${v.id}">Anular</button>` : ''}</td></tr>`).join('')}
  </tbody></table></div>` : `<div class="empty">Todavía no hay ventas hoy.</div>`}</section>`;
}

/* ---------------- CAJA ---------------- */
let cajaCalc = null;
const BILLETES = [20000, 10000, 2000, 1000, 500, 200, 100];
function contarBilletes() {
  let tot = 0; const det = [];
  BILLETES.forEach(b => { const n = parseInt($(`[data-bill="${b}"]`).value) || 0; tot += n * b; $('#bt' + b).textContent = n ? fmt(n * b) : ''; if (n) det.push(`${n}×${b}`); });
  const m = money($('[data-bill="m"]').value); if (m) { tot += m; det.push('monedas ' + m); }
  $('#contado').value = tot || ''; billetesTxt = det.length ? 'Billetes: ' + det.join(', ') : null; cajaFinal();
}
let billetesTxt = null;
function cajaFinal() {
  const el = $('#cajafin'), v = $('#contado')?.value.trim();
  if (!el || !cajaCalc) return;
  if (!v) { el.innerHTML = ''; return; }
  const { fondo, mov, otros } = cajaCalc, cont = money(v), efv = cont - fondo - mov;
  el.innerHTML = `<div class="sumline"><span>Efectivo contado</span><span class="num">${fmt(cont)}</span></div>
  <div class="sumline"><span>− Cambio (fondo inicial)</span><span class="num">−${fmt(fondo)}</span></div>
  ${mov ? `<div class="sumline"><span>${mov < 0 ? '+ Retiros' : '− Ingresos'} del día</span><span class="num">${mov < 0 ? '+' : '−'}${fmt(Math.abs(mov))}</span></div>` : ''}
  <div class="sumline"><span>+ Otros medios</span><span class="num">${fmt(otros)}</span></div>
  <div class="total"><span>Caja final del día</span><b class="num">${fmt(efv + otros)}</b></div>`;
}
/* ---------------- CAJAS (historial) ---------------- */
let PM = { medio: '', lista: null };
let CJ = { mes: new Date().toISOString().slice(0, 7), lista: null, cargando: false, sel: null, det: null };
async function cargarPagos() {
  if (!PM.medio) { PM.lista = null; return render(); }
  const [y, m] = CJ.mes.split('-').map(Number), ini = new Date(y, m - 1, 1).toISOString(), fin = new Date(y, m, 1).toISOString();
  const [vp, cc] = await Promise.all([
    q(sb.from('venta_pagos').select('monto,ventas!inner(numero,fecha,anulada,cliente_id)').eq('medio_pago_id', PM.medio).gte('ventas.fecha', ini).lt('ventas.fecha', fin)),
    q(sb.from('cuenta_corriente').select('monto,fecha,cliente_id').eq('tipo', 'pago').eq('medio_pago_id', PM.medio).gte('fecha', ini).lt('fecha', fin))]);
  const cli = id => D.clientes.find(c => c.id === id)?.nombre;
  PM.lista = [...vp.filter(x => !x.ventas.anulada).map(x => ({ f: x.ventas.fecha, c: 'Ticket #' + x.ventas.numero, cli: cli(x.ventas.cliente_id), m: +x.monto })),
    ...cc.map(x => ({ f: x.fecha, c: 'Cobro cuenta corriente', cli: cli(x.cliente_id), m: Math.abs(+x.monto) }))].sort((a, b) => a.f.localeCompare(b.f));
  render();
}
async function cargarCajas() {
  CJ.cargando = true;
  const [y, m] = CJ.mes.split('-').map(Number), ini = new Date(y, m - 1, 1).toISOString(), fin = new Date(y, m, 1).toISOString();
  const cs = await q(sb.from('cajas').select('*').gte('apertura', ini).lt('apertura', fin).order('apertura', { ascending: false }));
  const ids = cs.map(c => c.id), vs = ids.length ? await q(sb.from('ventas').select('caja_id,total,anulada,bonificada,costo_total,venta_pagos(monto,comision,medio_pago_id)').in('caja_id', ids)) : [];
  CJ.lista = cs.map(c => ({ ...c, ...totCaja(vs.filter(v => v.caja_id === c.id)) }));
  CJ.cargando = false; render();
}
function totCaja(vs) {
  const va = vs.filter(v => !v.anulada), med = {};
  let com = 0;
  va.forEach(v => v.venta_pagos.forEach(p => { med[p.medio_pago_id] = (med[p.medio_pago_id] || 0) + +p.monto; com += +p.comision; }));
  return { nv: va.filter(v => !v.bonificada).length, anul: vs.length - va.length, tot: va.reduce((t, v) => t + +v.total, 0), bon: va.filter(v => v.bonificada).reduce((t, v) => t + +v.costo_total, 0), med, com };
}
async function abrirCaja(id) {
  const [c] = await q(sb.from('cajas').select('*').eq('id', id));
  const [vs, ms] = await Promise.all([q(sb.from('ventas').select('*,venta_items(*),venta_pagos(*)').eq('caja_id', id).order('numero')), q(sb.from('caja_movimientos').select('*').eq('caja_id', id).order('fecha'))]);
  CJ.sel = id; CJ.det = { c, vs, ms, ...totCaja(vs) }; render(); scrollTo(0, 0);
}
const medNom = id => medio(id)?.nombre || '—';
function cajas() {
  if (CJ.sel && CJ.det) return cajaDetalle();
  if (!CJ.lista) { if (!CJ.cargando) cargarCajas().catch(e => { CJ.cargando = false; toast(e.message, 'bad'); }); return '<section class="panel"><div class="empty">Cargando cajas…</div></section>'; }
  const L = CJ.lista, mids = D.medios.filter(m => L.some(c => c.med[m.id])).map(m => m.id);
  const sum = k => L.reduce((t, c) => t + (c[k] || 0), 0), smed = id => L.reduce((t, c) => t + (c.med[id] || 0), 0);
  const cer = L.filter(c => c.estado === 'cerrada'), dif = cer.reduce((t, c) => t + +c.diferencia, 0);
  return `<section class="panel stack"><div class="row" style="align-items:end;justify-content:space-between"><h2 style="margin:0">Resumen de cajas</h2>
  <div style="flex:none"><label for="cj_mes">Mes</label><input type="month" id="cj_mes" value="${CJ.mes}"></div></div>
  <div class="kpis"><div class="kpi"><span>Cajas</span><b>${L.length}</b></div><div class="kpi"><span>Ventas</span><b>${sum('nv')}</b></div><div class="kpi"><span>Total vendido</span><b>${fmt(sum('tot'))}</b></div>
  <div class="kpi"><span>Comisiones</span><b>${fmt(sum('com'))}</b></div><div class="kpi"><span>Bonificado (costo)</span><b>${fmt(sum('bon'))}</b></div><div class="kpi"><span>Diferencias de caja</span><b class="${dif < 0 ? 'neg' : ''}">${dif > 0 ? '+' : ''}${fmt(dif)}</b></div></div>
  ${mids.length ? `<div class="kpis">${mids.map(id => `<div class="kpi"><span>${esc(medNom(id))}</span><b>${fmt(smed(id))}</b></div>`).join('')}</div>` : ''}
  </section>
  <section class="panel stack"><div class="row" style="align-items:end;justify-content:space-between"><h2 style="margin:0">Pagos por medio de pago</h2>
  <div style="flex:none;min-width:220px"><label for="pm_m">Medio</label><select id="pm_m"><option value="">Elegí un medio…</option>${D.medios.map(m => `<option value="${m.id}" ${PM.medio === m.id ? 'selected' : ''}>${esc(m.nombre)}</option>`).join('')}</select></div></div>
  ${PM.medio && PM.lista ? (PM.lista.length ? `<div class="tablewrap"><table><thead><tr><th>Fecha</th><th>Hora</th><th>Concepto</th><th>Cliente</th><th class="r">Monto</th></tr></thead><tbody>
  ${PM.lista.map(x => `<tr><td>${fecha(x.f)}</td><td class="num">${hora(x.f)}</td><td>${esc(x.c)}</td><td>${esc(x.cli || '')}</td><td class="r num">${fmt(x.m)}</td></tr>`).join('')}
  </tbody><tfoot><tr><th colspan="4">${PM.lista.length} pagos en el mes</th><th class="r num">${fmt(PM.lista.reduce((t, x) => t + x.m, 0))}</th></tr></tfoot></table></div>
  <div class="row"><button class="btn" data-act="pm_print">Imprimir</button></div>` : '<div class="empty">No hay pagos con este medio en el mes.</div>') : PM.medio ? '<div class="empty">Cargando…</div>' : ''}
  </section>
  <section class="panel stack"><h2>Cajas del mes</h2>${L.length ? `<div class="tablewrap"><table><thead><tr><th>Fecha</th><th>Estado</th><th class="r">Ventas</th>${mids.map(id => `<th class="r">${esc(medNom(id))}</th>`).join('')}<th class="r">Total</th><th class="r">Diferencia</th><th></th></tr></thead><tbody>
  ${L.map(c => `<tr><td>${fecha(c.apertura)} <span class="muted">${hora(c.apertura)}${c.cierre ? ' a ' + hora(c.cierre) : ''}</span></td><td>${c.estado === 'cerrada' ? 'Cerrada' : '<span class="pill ok">Abierta</span>'}</td><td class="r num">${c.nv}</td>
  ${mids.map(id => `<td class="r num">${c.med[id] ? fmt(c.med[id]) : '—'}</td>`).join('')}<td class="r num"><b>${fmt(c.tot)}</b></td>
  <td class="r num">${c.estado === 'cerrada' ? `<span class="${+c.diferencia < 0 ? 'neg' : ''}">${+c.diferencia > 0 ? '+' : ''}${fmt(c.diferencia)}</span>` : '—'}</td><td class="r"><button class="link" data-act="cjver" data-id="${c.id}">Ver caja</button></td></tr>`).join('')}
  </tbody><tfoot><tr><th>Total del mes</th><th></th><th class="r num">${sum('nv')}</th>${mids.map(id => `<th class="r num">${fmt(smed(id))}</th>`).join('')}<th class="r num">${fmt(sum('tot'))}</th><th class="r num">${dif > 0 ? '+' : ''}${fmt(dif)}</th><th></th></tr></tfoot></table></div>` : '<div class="empty">No hay cajas en este mes.</div>'}</section>`;
}
function cajaDetalle() {
  const { c, vs, ms, med, com, nv, anul, tot, bon } = CJ.det, cer = c.estado === 'cerrada';
  const ops = {}; vs.filter(v => !v.anulada).forEach(v => v.venta_pagos.forEach(p => ops[p.medio_pago_id] = (ops[p.medio_pago_id] || 0) + 1));
  const comM = {}; vs.filter(v => !v.anulada).forEach(v => v.venta_pagos.forEach(p => comM[p.medio_pago_id] = (comM[p.medio_pago_id] || 0) + +p.comision));
  const efId = Object.keys(med).filter(id => medio(id)?.es_efectivo), efe = efId.reduce((t, id) => t + med[id], 0);
  const movT = ms.reduce((t, m) => t + (m.tipo === 'retiro' ? -m.monto : +m.monto), 0);
  return `<div class="row" style="margin-bottom:12px"><button class="btn" data-act="cjvolver">← Volver al resumen</button></div>
  <section class="panel stack"><div class="row" style="justify-content:space-between;align-items:baseline"><h2 style="margin:0">Caja del ${fecha(c.apertura)}</h2>
  <span class="muted">Abierta ${hora(c.apertura)}${cer ? ` · cerrada ${fecha(c.cierre)} ${hora(c.cierre)}` : ' · <span class="pill ok">Abierta</span>'}</span></div>
  <div class="kpis"><div class="kpi"><span>Ventas</span><b>${nv}</b></div><div class="kpi"><span>Total vendido</span><b>${fmt(tot)}</b></div><div class="kpi"><span>Ticket promedio</span><b>${fmt(nv ? tot / nv : 0)}</b></div>
  <div class="kpi"><span>Anuladas</span><b>${anul}</b></div><div class="kpi"><span>Bonificado (costo)</span><b>${fmt(bon)}</b></div></div></section>
  <div class="grid2" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px;margin-top:16px">
  <section class="panel stack"><h2>Por medio de pago</h2><div class="tablewrap"><table><thead><tr><th>Medio</th><th class="r">Operaciones</th><th class="r">Bruto</th><th class="r">Comisión</th><th class="r">Neto</th></tr></thead><tbody>
  ${Object.keys(med).map(id => `<tr><td>${esc(medNom(id))}</td><td class="r num">${ops[id]}</td><td class="r num">${fmt(med[id])}</td><td class="r num">${comM[id] ? '−' + fmt(comM[id]) : '—'}</td><td class="r num">${fmt(med[id] - comM[id])}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Sin cobros.</td></tr>'}
  </tbody><tfoot><tr><th>Total</th><th></th><th class="r num">${fmt(tot)}</th><th class="r num">${com ? '−' + fmt(com) : '—'}</th><th class="r num">${fmt(tot - com)}</th></tr></tfoot></table></div></section>
  <section class="panel stack"><h2>Efectivo</h2>
  <div class="sumline"><span>Fondo inicial (cambio)</span><span class="num">${fmt(c.fondo_inicial)}</span></div>
  <div class="sumline"><span>Cobrado en efectivo</span><span class="num">${fmt(efe)}</span></div>
  ${ms.map(m => `<div class="sumline"><span>${m.tipo === 'retiro' ? 'Retiro' : 'Ingreso'} ${hora(m.fecha)}${m.detalle ? ' · ' + esc(m.detalle) : ''}</span><span class="num">${m.tipo === 'retiro' ? '−' : '+'}${fmt(m.monto)}</span></div>`).join('')}
  <div class="sumline"><b>Esperado</b><b class="num">${fmt(cer ? c.efectivo_esperado : +c.fondo_inicial + efe + movT)}</b></div>
  ${cer ? `<div class="sumline"><b>Contado</b><b class="num">${fmt(c.efectivo_contado)}</b></div><div class="sumline"><span>Diferencia</span><b class="num ${+c.diferencia < 0 ? 'neg' : ''}">${+c.diferencia > 0 ? '+' : ''}${fmt(c.diferencia)}</b></div>` : ''}
  ${c.notas ? `<p class="muted" style="margin:6px 0 0">${esc(c.notas)}</p>` : ''}
  ${cer ? `<div class="row"><button class="btn" data-act="cjedit" data-id="${c.id}">Editar</button><button class="btn" data-act="vercierre" data-id="${c.id}">Imprimir resumen</button></div>` : ''}</section></div>
  <section class="panel stack" style="margin-top:16px"><h2>Tickets (${vs.length})</h2>${vs.length ? `<div class="tablewrap"><table><thead><tr><th>Nº</th><th>Hora</th><th>Detalle</th><th>Medio</th><th class="r">Total</th><th></th></tr></thead><tbody>
  ${vs.map(v => `<tr${v.anulada ? ' class="anul"' : ''}><td class="num">${v.numero}</td><td class="num">${hora(v.fecha)}</td><td>${esc(v.venta_items.map(i => (i.cantidad > 1 ? i.cantidad + '× ' : '') + i.descripcion).join(', '))}${v.anulada ? ' <span class="pill bad">Anulado</span>' : v.bonificada ? ' <span class="pill">Bonificado</span>' : ''}</td>
  <td>${esc(v.venta_pagos.map(p => medNom(p.medio_pago_id)).join(' + ') || '—')}</td><td class="r num">${fmt(v.total)}</td><td class="r" style="white-space:nowrap"><button class="link" data-act="cjvert" data-id="${v.id}">Ver</button></td></tr>`).join('')}
  </tbody></table></div>` : '<div class="empty">Sin tickets.</div>'}</section>`;
}
function caja() {
  if (!D.caja) return `<div class="grid2"><section class="panel stack"><h2>Abrir la caja</h2>
    <div><label for="fondo">Fondo inicial en efectivo</label><input id="fondo" class="num" inputmode="numeric" placeholder="0"></div>
    <button class="btn primary" data-act="abrir">Abrir caja</button></section>
    <div class="stack">${dueno() ? historial() + cfgCaja() : ''}</div></div>`;
  const c = D.caja, va = D.ventas.filter(v => !v.anulada);
  const fact = va.reduce((s, v) => s + +v.total, 0), dscTot = va.reduce((s, v) => s + +v.descuento, 0),
    bon = va.filter(v => v.bonificada).reduce((s, v) => s + +v.costo_total, 0);
  const ef = D.resumen.filter(r => r.es_efectivo).reduce((s, r) => s + +r.bruto, 0);
  const mov = D.movs.reduce((s, m) => s + (m.tipo === 'ingreso' ? 1 : -1) * m.monto, 0);
  const esperado = +c.fondo_inicial + ef + mov, ciego = D.config.cierre_ciego && !dueno();
  const filas = D.resumen.map(r => {
    const m = medio(r.medio_pago_id), acr = new Date(); acr.setDate(acr.getDate() + (m.dias_acreditacion || 0));
    return `<tr><td>${esc(r.medio)}</td><td class="r num">${fmt(r.bruto)}</td><td class="r num">${+r.comision ? '−' + fmt(r.comision) : '—'}</td><td class="r num">${fmt(r.neto)}</td><td class="r">${m.es_cuenta_corriente ? 'a cobrar' : m.dias_acreditacion ? fecha(acr) : 'en el día'}</td></tr>`;
  }).join('');
  const otros = D.resumen.filter(r => !r.es_efectivo).reduce((s, r) => s + +r.bruto, 0);
  cajaCalc = { fondo: +c.fondo_inicial, mov, otros };
  return `${ciego ? '' : `<div class="kpis">${D.resumen.map(r => `<div class="kpi"><span>${esc(r.medio)}</span><b>${fmt(r.bruto)}</b></div>`).join('')}<div class="kpi"><span>Total vendido</span><b>${fmt(fact)}</b></div></div>`}
  <div class="kpis"><div class="kpi"><span>Ventas</span><b>${va.length}</b></div>
    <div class="kpi"><span>Descuentos</span><b>${fmt(dscTot)}</b></div><div class="kpi"><span>Bonificado (a costo)</span><b>${fmt(bon)}</b></div>
    ${ciego ? '' : `<div class="kpi"><span>Efectivo esperado en caja</span><b>${fmt(esperado)}</b></div>`}</div>
  <div class="grid2"><section class="panel stack">
    <h2>Por medio de pago</h2>
    <div class="tablewrap">${filas ? `<table><thead><tr><th>Medio</th><th class="r">Bruto</th><th class="r">Comisión</th><th class="r">Neto</th><th class="r">Acredita</th></tr></thead><tbody>${filas}</tbody></table>` : `<div class="empty">Todavía no hay cobros.</div>`}</div>
    <h2>Movimientos de efectivo</h2>
    <div class="tablewrap"><table><tbody><tr><td>${hora(c.apertura)} · Fondo inicial</td><td class="r num">${fmt(c.fondo_inicial)}</td></tr>
      ${D.movs.map(m => `<tr><td>${hora(m.fecha)} · ${m.tipo === 'retiro' ? 'Retiro' : 'Ingreso'}${m.detalle ? ' — ' + esc(m.detalle) : ''}</td><td class="r num">${m.tipo === 'retiro' ? '−' : ''}${fmt(m.monto)}</td></tr>`).join('')}
    </tbody></table></div>
  </section>
  <aside class="stack">
    <section class="panel stack"><h2>Retiro o ingreso de efectivo</h2>
      <div class="row"><div><label for="mvt">Tipo</label><select id="mvt"><option value="retiro">Retiro (pago, gasto)</option><option value="ingreso">Ingreso</option></select></div>
      <div><label for="mvm">Monto</label><input id="mvm" class="num" inputmode="numeric"></div></div>
      <div><label for="mvd">Detalle</label><input id="mvd" placeholder="Ej.: pago hielo"></div>
      <button class="btn" data-act="mov">Registrar</button></section>
    ${dueno() ? `<section class="panel stack"><h2>Administrar esta caja</h2><div class="row"><button class="btn" data-act="cjedit" data-id="${c.id}">Editar fondo</button><button class="btn" data-act="cjdel" data-id="${c.id}">Eliminar caja</button></div></section>` : ''}
    <section class="panel stack"><h2>Cerrar caja</h2>
      ${ciego ? '' : `<div><b>Para controlar antes de cerrar</b>${D.resumen.length ? D.resumen.map(r => `<div class="sumline"><span>${esc(r.medio)}</span><span class="num">${fmt(r.bruto)}</span></div>`).join('') : '<div class="muted">Sin cobros todavía.</div>'}
      <div class="sumline"><span>Efectivo en caja (con fondo y movimientos)</span><b class="num">${fmt(esperado)}</b></div>
      <p class="muted" style="margin:4px 0 0">Compará tarjetas con el cierre del posnet y transferencias con la app del banco.</p></div>`}
      <details class="billetes"><summary>Contar billetes</summary><div class="stack" style="gap:6px;margin-top:8px">
        ${BILLETES.map(b => `<div class="row" style="flex-wrap:nowrap;align-items:center"><span class="num" style="flex:none;width:72px">${fmt(b)}</span><span style="flex:none">×</span><input class="num" data-bill="${b}" inputmode="numeric" placeholder="0" style="width:80px;flex:none" aria-label="Billetes de ${b}"><span class="num muted" id="bt${b}" style="flex:1;text-align:right"></span></div>`).join('')}
        <div class="row" style="flex-wrap:nowrap;align-items:center"><span style="flex:none;width:72px">Monedas</span><input class="num" data-bill="m" inputmode="numeric" placeholder="$ 0" style="width:118px;flex:none" aria-label="Monedas en pesos"></div>
      </div></details>
      <div><label for="contado">Efectivo contado</label><input id="contado" class="num" inputmode="numeric" placeholder="${ciego ? 'Contá y cargá el total' : Math.round(esperado)}"></div>
      ${ciego ? '' : '<div id="cajafin"></div>'}
      <p class="muted" style="margin:0">${ciego ? 'Cierre ciego: cargá lo que contaste. La diferencia la ve el dueño.' : 'Se compara lo contado con lo esperado y se guarda la diferencia.'}</p>
      <button class="btn primary" data-act="cerrar">Cerrar caja</button></section>
    ${dueno() ? cfgCaja() : ''}
  </aside></div>`;
}
function cfgCaja() {
  return `<section class="panel stack"><h2>Opciones de caja</h2>
  <label class="check"><input type="checkbox" data-cfg="cierre_ciego" ${D.config.cierre_ciego ? 'checked' : ''}> Cierre ciego: el vendedor no ve el efectivo esperado</label>
  <label class="check"><input type="checkbox" data-cfg="vendedor_puede_anular" ${D.config.vendedor_puede_anular ? 'checked' : ''}> El vendedor puede anular tickets</label>
  <label class="check"><input type="checkbox" data-cfg="vender_sin_stock" ${D.config.vender_sin_stock ? 'checked' : ''}> Permitir vender sin stock (el stock queda en negativo hasta que cargues mercadería)</label></section>`;
}
let lastCierre = null;
async function verCierre(id, res) {
  const [cj, rs, vs, ms] = await Promise.all([
    q(sb.from('cajas').select('*').eq('id', id)).then(x => x[0]).catch(() => null),
    q(sb.rpc('resumen_caja', { p_caja: id })),
    q(sb.from('ventas').select('total,descuento,bonificada,costo_total,anulada').eq('caja_id', id)),
    q(sb.from('caja_movimientos').select('*').eq('caja_id', id).order('fecha'))
  ]);
  const va = vs.filter(v => !v.anulada), c = cj || {};
  const verEsp = dueno() || !D.config.cierre_ciego;
  lastCierre = {
    ap: c.apertura, ci: c.cierre || new Date().toISOString(), fondo: +c.fondo_inicial || 0,
    n: va.filter(v => !v.bonificada).length, anul: vs.length - va.length,
    fact: va.reduce((t, v) => t + +v.total, 0), dsc: va.reduce((t, v) => t + +v.descuento, 0),
    bon: va.filter(v => v.bonificada).reduce((t, v) => t + +v.costo_total, 0),
    medios: rs, movs: ms, notas: c.notas,
    esp: verEsp ? (res?.esperado ?? c.efectivo_esperado) : null, cont: res?.contado ?? c.efectivo_contado,
    dif: verEsp ? (res?.diferencia ?? c.diferencia) : null
  };
  dlg(`<h2>Cierre de caja</h2><div class="ticket">${cierreHTML(lastCierre)}</div>
  <div class="row"><button class="btn" data-act="cerrardlg">Listo</button><button class="btn primary" data-act="cierreprint">Imprimir</button></div>`);
}
function cierreHTML(k) {
  const L = (a, b) => `<div class="l"><span>${a}</span><span>${b}</span></div>`;
  const com = k.medios.reduce((t, m) => t + +m.comision, 0);
  return `<div class="c"><b>CIERRE DE CAJA</b><br>${k.ap ? fecha(k.ap) + ' ' + hora(k.ap) + ' a ' : ''}${fecha(k.ci)} ${hora(k.ci)}</div><hr>
  ${L('Ventas', k.n)}${k.anul ? L('Anuladas', k.anul) : ''}${L('<b>Facturado</b>', '<b>' + fmt(k.fact) + '</b>')}${k.dsc ? L('Descuentos', fmt(k.dsc)) : ''}${k.bon ? L('Bonificado (costo)', fmt(k.bon)) : ''}<hr>
  <div><b>Por medio de pago</b></div>
  ${k.medios.length ? k.medios.map(m => L(esc(m.medio), fmt(m.bruto)) + (+m.comision ? L('&nbsp; comisión', '−' + fmt(m.comision)) : '')).join('') : '<div>Sin cobros</div>'}
  ${com ? L('Neto a recibir', fmt(k.medios.reduce((t, m) => t + +m.neto, 0))) : ''}<hr>
  <div><b>Efectivo</b></div>${L('Fondo inicial', fmt(k.fondo))}${L('Cobrado en efectivo', fmt(k.medios.filter(m => m.es_efectivo).reduce((t, m) => t + +m.bruto, 0)))}
  ${k.movs.map(m => L((m.tipo === 'retiro' ? 'Retiro' : 'Ingreso') + (m.detalle ? ' ' + esc(m.detalle) : ''), (m.tipo === 'retiro' ? '−' : '') + fmt(m.monto))).join('')}
  ${k.esp != null ? L('<b>Esperado</b>', '<b>' + fmt(k.esp) + '</b>') : ''}${L('<b>Contado</b>', '<b>' + fmt(k.cont) + '</b>')}${k.dif != null ? L('Diferencia', (k.dif > 0 ? '+' : '') + fmt(k.dif)) : ''}${k.notas ? `<hr><div>${esc(k.notas)}</div>` : ''}`;
}
function historial() {
  return `<section class="panel stack"><h2>Cierres anteriores</h2>${D.cierres.length ? `<div class="tablewrap"><table><thead><tr><th>Cierre</th><th class="r">Esperado</th><th class="r">Contado</th><th class="r">Diferencia</th><th></th></tr></thead><tbody>
  ${D.cierres.map(c => `<tr><td>${fecha(c.cierre)} ${hora(c.cierre)}</td><td class="r num">${fmt(c.efectivo_esperado)}</td><td class="r num">${fmt(c.efectivo_contado)}</td><td class="r"><span class="pill ${Math.abs(c.diferencia) < 1 ? 'ok' : c.diferencia < 0 ? 'bad' : 'warn'}">${c.diferencia > 0 ? '+' : ''}${fmt(c.diferencia)}</span></td><td class="r"><span style="white-space:nowrap"><button class="link" data-act="vercierre" data-id="${c.id}">Ver detalle</button> <button class="link" data-act="cjedit" data-id="${c.id}">Editar</button> <button class="link" data-act="cjdel" data-id="${c.id}">Eliminar</button></span></td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty">Cuando cierres la primera caja, aparece acá.</div>`}</section>`;
}

/* ---------------- PRODUCTOS ---------------- */
const perfil = id => (D.perfiles || []).find(p => p.id === id);
function calcPrecio(costo, sumarIva, perfilId, manual) {
  if (manual !== '' && manual != null) return money(manual);
  const cf = costo * (sumarIva ? 1 + D.config.iva_pct / 100 : 1), g = perfil(perfilId);
  return g ? Math.ceil(cf * (1 + g.porcentaje / 100) / g.redondeo) * g.redondeo : cf;
}
const coincide = (txt, q) => q.split(/\s+/).filter(Boolean).every(w => w[0] === '-' ? (w.length < 2 || !txt.includes(w.slice(1))) : txt.includes(w));
let fpTxt = '', etq = { on: false, cant: {}, tam: '25' }, pfil = { rubro: '', orden: 'nombre' };
const rubroDe = p => p.rubro_id ? (D.rubros || []).find(r => r.id === p.rubro_id)?.nombre || '' : p.rubro || '';
const totEtq = () => Object.values(etq.cant).reduce((s, n) => s + (parseInt(n) || 0), 0);
function productos() {
  const todos = dueno() ? D.productos : D.catalogo;
  const rubros = [...new Set(todos.map(rubroDe).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const ord = { nombre: (a, b) => a.nombre.localeCompare(b.nombre), pdesc: (a, b) => b.precio - a.precio, pasc: (a, b) => a.precio - b.precio, sasc: (a, b) => a.stock - b.stock };
  const lista = todos.filter(p => !pfil.rubro || (pfil.rubro === '_sin' ? !rubroDe(p) : rubroDe(p) === pfil.rubro)).sort(ord[pfil.orden]);
  const oculto = p => !coincide(sinT(p.nombre + ' ' + (p.codigo_barras || '')), fpTxt);
  return `<section class="panel stack"><div class="row"><div style="flex:3"><label for="fp">Buscar</label><input id="fp" placeholder="Nombre o código · usá -palabra para excluir" value="${esc(fpTxt)}"></div>
  <div style="flex:1.2"><label for="pf_r">Rubro</label><select id="pf_r"><option value="">Todos</option>${rubros.map(r => `<option ${pfil.rubro === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}<option value="_sin" ${pfil.rubro === '_sin' ? 'selected' : ''}>Sin rubro</option></select></div>
  <div style="flex:1.2"><label for="pf_o">Ordenar</label><select id="pf_o">${[['nombre', 'Por nombre'], ['pdesc', 'Más caros primero'], ['pasc', 'Más baratos primero'], ['sasc', 'Menos stock primero']].map(([k, t]) => `<option value="${k}" ${pfil.orden === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
  <button class="btn" style="flex:none;white-space:nowrap" data-act="p_lista">Imprimir lista</button>${dueno() ? '<button class="btn" style="flex:none;white-space:nowrap" data-act="p_xls">Exportar Excel</button>' : ''}  <button class="btn${etq.on ? ' primary' : ''}" style="flex:none;white-space:nowrap" data-act="etq_on">${etq.on ? 'Cerrar etiquetas' : 'Etiquetas'}</button>
  ${dueno() ? `<button class="btn primary" style="flex:none;white-space:nowrap" data-act="nuevo">+ Producto</button>` : ''}</div>
  ${etq.on ? etqBar() : ''}
  <div class="tablewrap"><table id="tprod"><thead><tr>${etq.on ? '<th>Etiquetas</th>' : ''}<th>Producto</th><th>Código de barras</th>${dueno() ? '<th class="r">Costo</th><th>Perfil</th>' : ''}<th class="r">Venta</th><th class="r">Stock</th>${dueno() ? '<th></th>' : ''}</tr></thead><tbody>
  ${lista.map(p => `<tr data-id="${p.id}" data-txt="${esc(sinT(p.nombre + ' ' + (p.codigo_barras || '')))}"${oculto(p) ? ' hidden' : ''}>
  ${etq.on ? `<td><input class="num" style="width:64px" data-etq="${p.id}" value="${etq.cant[p.id] || ''}" placeholder="0" inputmode="numeric" aria-label="Cantidad de etiquetas"></td>` : ''}
  <td>${esc(p.nombre)}${venceTxt(p.vencimiento)}</td><td class="num">${esc(p.codigo_barras || '—')}</td>
  ${dueno() ? `<td class="r num">${fmt(p.costo_con_iva)}<div class="muted">${p.sumar_iva ? '+IVA' : 'IVA incl.'}</div></td><td>${p.precio_manual != null ? '<span class="pill warn">Precio fijo</span>' : p.perfil ? esc(p.perfil) + ' +' + (+p.perfil_pct) + '%' : '—'}</td>` : ''}
  <td class="r num"><b>${fmt(p.precio)}</b></td>
  <td class="r num">${p.stock} ${p.stock <= p.stock_minimo ? '<span class="pill warn">bajo</span>' : ''}<div class="muted">mín. ${p.stock_minimo}</div></td>
  ${dueno() ? `<td class="r" style="white-space:nowrap"><button class="link" data-act="sumst" data-id="${p.id}">+ Stock</button> <button class="link" data-act="editar" data-id="${p.id}">Editar</button></td>` : ''}</tr>`).join('')}
  </tbody></table>${lista.length ? '' : pfil.rubro ? '<div class="empty">No hay productos en ese rubro.</div>' : `<div class="empty">Todavía no hay productos.${dueno() ? ' Cargá el primero con «+ Producto».' : ''}</div>`}</div></section>`;
}
function etqBar() {
  return `<div class="msg ok row" style="align-items:center;gap:8px 12px">
    <span style="flex:3;min-width:200px">Poné cuántas etiquetas querés de cada producto o promoción y tocá <b>Imprimir</b>. Se arman en hojas A4 con líneas de corte.</span>
    <select id="etq_tam" style="flex:none;width:auto" aria-label="Tamaño"><option value="25" ${etq.tam === '25' ? 'selected' : ''}>6 × 2,5 cm · con logo (33 por hoja)</option><option value="15" ${etq.tam === '15' ? 'selected' : ''}>7 × 1,5 cm · nombre y precio (36 por hoja)</option><option value="80" ${etq.tam === '80' ? 'selected' : ''}>6 × 8 cm · grande (9 por hoja)</option></select>
    <button class="link" style="flex:none" data-act="etq_uno">1 a los que se ven</button><button class="link" style="flex:none" data-act="etq_cero">Limpiar</button>
    <button class="btn primary" style="flex:none;white-space:nowrap" data-act="etq_print" id="etq_btn">Imprimir ${totEtq()} etiquetas</button></div>`;
}
function etiquetasHTML() {
  const lista = dueno() ? D.productos : D.catalogo, hoy = new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  // achica la letra del nombre según el largo, para que entre completo
  const tn = n => { const L = n.length, [a, b] = etq.tam === '15' ? [34, 42] : etq.tam === '80' ? [40, 70] : [48, 60]; return L <= a ? '' : L <= b ? ' s2' : ' s3'; };
  const items = [...lista.map(p => ({ ...p, k: p.id })), ...(D.promos || []).map(c => ({ nombre: c.nombre, precio: c.precio, k: 'c:' + c.id, promo: true }))];
  const nom = p => (p.promo ? '<b class="etq-promo">PROMO</b> ' : '') + esc(p.nombre);
  const una = etq.tam === '80' ? p => `<div class="etq"><img src="logo.png" alt="" class="etq-logo"><div class="etq-n${tn(p.nombre)}">${nom(p)}</div><div class="etq-p${fmt(p.precio).length > 7 ? ' largo' : ''}">${fmt(p.precio)}</div><span class="etq-f">act. ${hoy}</span></div>`
    : etq.tam === '15' ? p => `<div class="etq"><div class="etq-n${tn(p.nombre)}">${nom(p)}</div><div class="etq-p${fmt(p.precio).length > 7 ? ' largo' : ''}">${fmt(p.precio)}</div></div>` : p => `<div class="etq"><div class="etq-n${tn(p.nombre)}">${nom(p)}</div><div class="etq-b"><div class="etq-i"><img src="logo.png" alt=""><span>act. ${hoy}</span></div><div class="etq-p${fmt(p.precio).length > 7 ? ' largo' : ''}">${fmt(p.precio)}</div></div></div>`;
  return `<div class="hoja-etq h${etq.tam}">${items.flatMap(p => Array(parseInt(etq.cant[p.k]) || 0).fill(p)).map(una).join('')}</div>`;
}
function venceTxt(v) {
  if (!v) return '';
  const d = Math.round((new Date(v + 'T12:00') - new Date()) / 864e5);
  return `<div><span class="pill ${d < 0 ? 'bad' : d <= 30 ? 'warn' : 'ok'}">${d < 0 ? 'vencido' : 'vence'} ${fecha(v + 'T12:00')}</span></div>`;
}
function editar(id) {
  const p = id ? D.productos.find(x => x.id === id) : { id: '', codigo_barras: '', nombre: '', costo: 0, sumar_iva: true, perfil_id: D.perfiles[0]?.id, precio_manual: null, stock: 0, stock_minimo: 0, rubro_id: null };
  dlg(`<h2>${id ? 'Editar producto' : 'Nuevo producto'}</h2>
  <div><label for="e_n">Nombre</label><input id="e_n" value="${esc(p.nombre)}"></div>
  <div class="row"><div><label for="e_cb">Código de barras (del envase)</label><input id="e_cb" class="num" value="${esc(p.codigo_barras || '')}" placeholder="Escaneá el envase"></div>
    <div><label for="e_ru">Rubro</label><select id="e_ru"><option value="">—</option>${D.rubros.map(r => `<option value="${r.id}" ${r.id === p.rubro_id ? 'selected' : ''}>${esc(r.nombre)}</option>`).join('')}</select></div></div>
  <div class="row"><div><label for="e_st">Stock</label><input id="e_st" class="num" value="${p.stock}"></div><div><label for="e_mi">Avisar con</label><input id="e_mi" class="num" value="${p.stock_minimo}"></div><div><label for="e_ve">Vencimiento (opcional)</label><input id="e_ve" type="date" value="${esc(p.vencimiento || '')}"></div></div>
  <div class="row"><div><label for="e_co">Costo unitario</label><input id="e_co" class="num" value="${+p.costo}"></div><div><label for="e_iv">IVA</label><select id="e_iv"><option value="1" ${p.sumar_iva ? 'selected' : ''}>Sumar ${+D.config.iva_pct}% al costo</option><option value="0" ${!p.sumar_iva ? 'selected' : ''}>El costo ya incluye IVA</option></select></div></div>
  <div class="row"><div><label for="e_pf">Perfil de ganancia</label><select id="e_pf">${D.perfiles.map(f => `<option value="${f.id}" ${f.id === p.perfil_id ? 'selected' : ''}>${esc(f.nombre)} +${+f.porcentaje}%</option>`).join('')}</select></div>
    <div><label for="e_ma">Precio fijo (opcional)</label><input id="e_ma" class="num" value="${p.precio_manual ?? ''}" placeholder="vacío = usa el perfil"></div></div>
  <div class="msg ok" id="e_prev"></div>
  <div class="row">${id ? `<button class="btn" data-act="borrarprod" data-id="${id}">Dar de baja</button>` : ''}<button class="btn" data-act="cerrardlg">Cancelar</button><button class="btn primary" data-act="guardar" data-id="${p.id}">Guardar</button></div>`);
  const prev = () => { const co = dec($('#e_co').value), iv = $('#e_iv').value === '1'; $('#e_prev').textContent = `Precio de venta: ${fmt(calcPrecio(co, iv, $('#e_pf').value, $('#e_ma').value))} · costo final ${fmt(co * (iv ? 1 + D.config.iva_pct / 100 : 1))}`; };
  $('#dlgBody').oninput = prev; prev();
}
async function guardarProducto(id) {
  const datos = {
    nombre: $('#e_n').value.trim(), codigo_barras: $('#e_cb').value.trim() || null, rubro_id: $('#e_ru').value || null,
    costo: dec($('#e_co').value), sumar_iva: $('#e_iv').value === '1', perfil_id: $('#e_pf').value || null,
    precio_manual: $('#e_ma').value.trim() === '' ? null : money($('#e_ma').value), stock_minimo: parseInt($('#e_mi').value) || 0, vencimiento: $('#e_ve').value || null
  };
  if (!datos.nombre) return $('#e_n').focus();
  const stock = parseInt($('#e_st').value) || 0;
  if (id) {
    const ant = D.productos.find(p => p.id === id).stock;
    await q(sb.from('productos').update({ ...datos, stock }).eq('id', id));
    if (stock !== ant) await q(sb.from('stock_movimientos').insert({ producto_id: id, tipo: 'ajuste', cantidad: stock - ant, usuario_id: U.id, nota: 'Ajuste manual' }));
  } else {
    const ex = datos.codigo_barras ? (await q(sb.from('productos').select('id,activo,stock').eq('codigo_barras', datos.codigo_barras)))[0] : null;
    if (ex && ex.activo) throw new Error('Ya hay un producto con ese código de barras.');
    if (ex) {   // estaba dado de baja: se reactiva con los datos nuevos
      await q(sb.from('productos').update({ ...datos, stock: ex.stock + stock, activo: true }).eq('id', ex.id));
      if (stock) await q(sb.from('stock_movimientos').insert({ producto_id: ex.id, tipo: 'ajuste', cantidad: stock, usuario_id: U.id, nota: 'Reactivado' }));
    } else {
      const n = await q(sb.from('productos').insert({ ...datos, stock }).select().single());
      if (stock) await q(sb.from('stock_movimientos').insert({ producto_id: n.id, tipo: 'inicial', cantidad: stock, usuario_id: U.id }));
    }
  }
  $('#dlg').close(); await cargar(); toast('Producto guardado.');
}

/* ---------------- PROMOCIONES ---------------- */
const prodD = id => D.productos.find(p => p.id === id);
const sumas = items => ({ sep: items.reduce((s, i) => s + (prodD(i.pid)?.precio || 0) * i.q, 0), cos: items.reduce((s, i) => s + (prodD(i.pid)?.costo_con_iva || 0) * i.q, 0) });
function promos() {
  return `<section class="panel stack" style="max-width:960px"><div class="row"><div style="flex:3"><h2 style="margin:0">Promociones y combos</h2><p class="muted" style="margin:4px 0 0">Le ponés un precio al combo. Al venderlo, se descuenta el stock de cada producto que lo forma.</p></div><button class="btn${etq.on ? ' primary' : ''}" style="flex:none;white-space:nowrap" data-act="etq_on">${etq.on ? 'Cerrar etiquetas' : 'Etiquetas'}</button><button class="btn primary" style="flex:0;white-space:nowrap" data-act="ncombo" ${D.productos.length ? '' : 'disabled'}>+ Promoción</button></div>
  ${etq.on ? etqBar() : ''}
  ${D.promos.length ? `<div class="tablewrap"><table id="tpromo"><thead><tr>${etq.on ? '<th>Etiquetas</th>' : ''}<th>Promoción</th><th>Incluye</th><th class="r">Por separado</th><th class="r">Precio promo</th><th class="r">Disponibles</th><th></th></tr></thead><tbody>
  ${D.promos.map(c => { const { sep, cos } = sumas(c.items.map(i => ({ pid: i.producto_id, q: i.cantidad }))); return `<tr data-id="c:${c.id}">${etq.on ? `<td><input class="num" style="width:64px" data-etq="c:${c.id}" value="${etq.cant['c:' + c.id] || ''}" placeholder="0" inputmode="numeric" aria-label="Cantidad de etiquetas"></td>` : ''}<td>${esc(c.nombre)}<div class="muted">${esc(c.codigo || 'sin código')}</div></td><td>${c.items.map(i => i.cantidad + '× ' + esc(i.nombre) + (D.productos.some(p => p.id === i.producto_id) ? '' : ' <span class="pill bad">dado de baja</span>')).join('<br>')}</td><td class="r num">${fmt(sep)}</td><td class="r num"><b>${fmt(c.precio)}</b><div class="muted">ganancia ${fmt(c.precio - cos)} · ${pctTxt(c.precio, cos)}</div></td><td class="r num">${c.disponibles}</td><td class="r"><button class="link" data-act="ecombo" data-id="${c.id}">Editar</button></td></tr>`; }).join('')}</tbody></table></div>`
    : `<div class="empty">Todavía no hay promociones.${D.productos.length ? ' Creá la primera con «+ Promoción».' : ' Primero cargá productos.'}</div>`}</section>`;
}
function editCombo(id) {
  const c = id ? promo(id) : null;
  ce = c ? { id: c.id, nombre: c.nombre, codigo: c.codigo || '', precio: String(+c.precio), items: c.items.map(i => ({ pid: i.producto_id, q: i.cantidad })) }
    : { id: '', nombre: '', codigo: '', precio: '', items: [{ pid: D.productos[0].id, q: 1 }] };
  drawCombo();
}
function drawCombo() {
  const { sep, cos } = sumas(ce.items), pr = money(ce.precio);
  dlg(`<h2>${ce.id ? 'Editar promoción' : 'Nueva promoción'}</h2>
  <div class="row"><div style="flex:2"><label for="k_n">Nombre</label><input id="k_n" data-ce="nombre" value="${esc(ce.nombre)}" placeholder="Ej.: Combo Fernet"></div><div><label for="k_cb">Código (opcional)</label><input id="k_cb" data-ce="codigo" class="num" value="${esc(ce.codigo)}"></div></div>
  <label>Productos que incluye</label>
  ${ce.items.map((i, x) => `<div class="row" style="flex-wrap:nowrap"><select data-ci="pid" data-i="${x}" style="flex:1;min-width:0" aria-label="Producto">${D.productos.some(p => p.id === i.pid) ? '' : '<option value="" selected>Producto dado de baja: elegí otro</option>'}${D.productos.map(p => `<option value="${p.id}" ${p.id === i.pid ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select><input class="num" data-ci="q" data-i="${x}" value="${i.q}" style="flex:none;min-width:0;width:64px" aria-label="Cantidad">${ce.items.length > 1 ? `<button class="link" style="flex:none;min-width:0" data-act="kdel" data-i="${x}">Quitar</button>` : ''}</div>`).join('')}
  <button class="link" style="align-self:start" data-act="kadd">+ Agregar producto</button>
  <div><label for="k_p">Precio de la promoción</label><input id="k_p" data-ce="precio" class="num" inputmode="numeric" value="${esc(ce.precio)}" placeholder="${Math.round(sep)}"></div>
  <div class="msg ok">Por separado: ${fmt(sep)} · Costo: ${fmt(cos)}${pr ? ` · Ganancia: ${fmt(pr - cos)} (${pctTxt(pr, cos)} sobre costo)` : ''}</div>
  <div class="row">${ce.id ? `<button class="btn" data-act="kborrar">Dar de baja</button>` : ''}<button class="btn" data-act="cerrardlg">Cancelar</button><button class="btn primary" data-act="kguardar">Guardar</button></div>`);
}
async function guardarCombo() {
  if (!ce.nombre.trim()) return $('#k_n').focus();
  if (!money(ce.precio)) return $('#k_p').focus();
  const items = {};
  ce.items.forEach(i => items[i.pid] = (items[i.pid] || 0) + Math.max(1, parseInt(i.q) || 1));
  const datos = { nombre: ce.nombre.trim(), codigo: ce.codigo.trim() || null, precio: money(ce.precio), activa: true };
  let id = ce.id;
  if (id) { await q(sb.from('promociones').update(datos).eq('id', id)); await q(sb.from('promocion_items').delete().eq('promocion_id', id)); }
  else id = (await q(sb.from('promociones').insert(datos).select().single())).id;
  await q(sb.from('promocion_items').insert(Object.entries(items).map(([pid, c]) => ({ promocion_id: id, producto_id: pid, cantidad: c }))));
  $('#dlg').close(); await cargar(); toast('Promoción guardada.');
}

/* ---------------- CLIENTES ---------------- */
function clientes() {
  const mediosCobro = D.medios.filter(m => !m.es_cuenta_corriente);
  return `<section class="panel stack" style="max-width:900px"><h2>Cuentas corrientes</h2>
  <div class="tablewrap"><table><thead><tr><th>Cliente</th><th class="r">Debe</th><th class="r">Límite</th><th>Registrar pago</th></tr></thead><tbody>
  ${D.clientes.map(c => `<tr><td>${esc(c.nombre)}${c.telefono ? `<div class="muted">${esc(c.telefono)}</div>` : ''}<div><button class="link" style="padding:0" data-act="cchist" data-id="${c.id}">Ver historial</button></div></td><td class="r num">${+c.saldo ? `<b>${fmt(c.saldo)}</b>` : '—'}</td>
  <td class="r num">${dueno() ? `<input class="num inline" style="width:110px;text-align:right" data-lim="${c.id}" value="${+c.limite_credito}" aria-label="Límite">` : fmt(c.limite_credito)}</td>
  <td><div class="row" style="flex-wrap:nowrap"><input class="num" id="cp_${c.id}" placeholder="Monto" inputmode="numeric" style="min-width:90px"><select id="cm_${c.id}" style="min-width:110px" aria-label="Medio">${mediosCobro.map(m => `<option value="${m.id}">${esc(m.nombre)}</option>`).join('')}</select><button class="btn" style="flex:0" data-act="pagocc" data-id="${c.id}" ${+c.saldo > 0 ? '' : 'disabled'}>Cobrar</button></div></td></tr>`).join('')}
  </tbody></table>${D.clientes.length ? '' : '<div class="empty">Todavía no hay clientes.</div>'}</div>
  <div class="row"><div style="flex:2"><label for="nc">Nuevo cliente</label><input id="nc" placeholder="Nombre"></div><div><label for="nt">Teléfono</label><input id="nt"></div>
  ${dueno() ? `<div><label for="nl">Límite</label><input id="nl" class="num" value="50000"></div>` : ''}<button class="btn" style="flex:0" data-act="addcli">Agregar</button></div>
  ${dueno() ? '' : '<p class="muted" style="margin:0">Los clientes nuevos quedan con límite $0 hasta que el dueño les asigne uno.</p>'}</section>`;
}

let lastRecibo = null, histHTML = '';
function reciboHTML(r) {
  return `<div class="c"><img src="logo.png" alt="${esc(D.config.nombre_local)}" class="tlogo">${fecha(r.fecha)} ${hora(r.fecha)}</div><hr>
  <div class="c"><b>RECIBO DE PAGO</b><br>Cuenta corriente</div><hr>
  <div>Cliente: ${esc(r.cliente)}</div><div class="l"><span>Pagó (${esc(r.medio)})</span><b>${fmt(r.monto)}</b></div>
  <div class="l"><span>Saldo pendiente</span><b>${fmt(r.saldo)}</b></div><hr><div class="c">${esc(D.config.pie_ticket)}</div>`;
}
async function dlgHistorial(id) {
  const c = D.clientes.find(x => x.id === id);
  const movs = await q(sb.from('cuenta_corriente').select('*, ventas(numero, venta_items(descripcion, cantidad)), medios_pago(nombre)').eq('cliente_id', id).order('fecha'));
  let saldo = 0; const filas = movs.map(m => { saldo += +m.monto; return { ...m, saldo }; }).reverse();
  const det = m => m.tipo === 'cargo' ? `Compra${m.ventas ? ' · ticket #' + m.ventas.numero : ''}${m.ventas?.venta_items?.length ? `<div class="muted">${m.ventas.venta_items.map(i => i.cantidad + '× ' + esc(i.descripcion)).join(', ')}</div>` : ''}`
    : m.tipo === 'pago' ? `Pago${m.medios_pago ? ' · ' + esc(m.medios_pago.nombre) : ''}` : m.tipo === 'anulacion' ? `Anulación${m.ventas ? ' del ticket #' + m.ventas.numero : ''}` : esc(m.detalle || 'Ajuste');
  histHTML = `<div class="c"><img src="logo.png" alt="${esc(D.config.nombre_local)}" class="tlogo"><b>ESTADO DE CUENTA</b><br>${esc(c.nombre)}<br>${fecha(new Date())}</div><hr>
  ${filas.slice().reverse().map(m => `<div class="l"><span>${fecha(m.fecha)} ${m.tipo === 'cargo' ? 'Compra' + (m.ventas ? ' #' + m.ventas.numero : '') : m.tipo === 'pago' ? 'Pago' : m.tipo === 'anulacion' ? 'Anulación' : 'Ajuste'}</span><span>${+m.monto > 0 ? '' : '-'}${fmt(Math.abs(m.monto))}</span></div>`).join('')}<hr>
  <div class="l"><b>SALDO</b><b>${fmt(saldo)}</b></div>`;
  const tot = t => movs.filter(m => m.tipo === t).reduce((s, m) => s + Math.abs(+m.monto), 0);
  dlg(`<h2>Cuenta de ${esc(c.nombre)}</h2>
  <div class="kpis" style="margin:0"><div class="kpi"><span>Debe hoy</span><b>${fmt(c.saldo)}</b></div><div class="kpi"><span>Compró en total</span><b>${fmt(tot('cargo'))}</b></div><div class="kpi"><span>Pagó en total</span><b>${fmt(tot('pago'))}</b></div></div>
  ${filas.length ? `<div class="tablewrap" style="max-height:50vh;overflow:auto"><table><thead><tr><th>Fecha</th><th>Movimiento</th><th class="r">Compra</th><th class="r">Pago</th><th class="r">Saldo</th></tr></thead><tbody>
  ${filas.map(m => `<tr><td class="num" style="white-space:nowrap">${fecha(m.fecha)}<div class="muted">${hora(m.fecha)}</div></td><td>${det(m)}</td>
    <td class="r num">${+m.monto > 0 ? fmt(m.monto) : ''}</td><td class="r num" style="color:var(--ok)">${+m.monto < 0 ? fmt(-m.monto) : ''}</td><td class="r num"><b>${fmt(m.saldo)}</b></td></tr>`).join('')}
  </tbody></table></div>` : '<div class="empty">Este cliente todavía no tiene movimientos.</div>'}
  <div class="row"><button class="btn" data-act="cerrardlg">Cerrar</button>${filas.length ? '<button class="btn primary" data-act="cchprint">Imprimir estado de cuenta</button>' : ''}</div>`);
}

/* ---------------- PERFILES ---------------- */
function perfiles() {
  return `<section class="panel stack" style="max-width:780px"><h2>Perfiles de ganancia</h2>
  <p class="muted" style="margin:0">Precio de venta = costo (con IVA si corresponde) + el porcentaje del perfil, redondeado hacia arriba. Al cambiar un perfil se recalculan todos sus productos.</p>
  <div class="tablewrap"><table><thead><tr><th>Nombre</th><th>% sobre costo</th><th>Redondear a</th><th class="r">Productos</th><th></th></tr></thead><tbody>
  ${D.perfiles.map(f => { const n = D.productos.filter(p => p.perfil_id === f.id).length; return `<tr><td><input data-perf="nombre" data-id="${f.id}" value="${esc(f.nombre)}" aria-label="Nombre"></td>
  <td><input class="num" data-perf="porcentaje" data-id="${f.id}" value="${+f.porcentaje}" inputmode="decimal" aria-label="Porcentaje"></td>
  <td><select data-perf="redondeo" data-id="${f.id}" aria-label="Redondeo">${[1, 10, 50, 100, 500].map(r => `<option value="${r}" ${r === f.redondeo ? 'selected' : ''}>$${r}</option>`).join('')}</select></td>
  <td class="r num">${n}</td><td class="r">${n ? '' : `<button class="link" data-act="delperf" data-id="${f.id}">Borrar</button>`}</td></tr>`; }).join('')}
  </tbody></table></div><button class="btn" style="align-self:start" data-act="addperf">+ Nuevo perfil</button></section>
  ${perfilesPorCategoria()}`;
}

/* ---------------- AJUSTES ---------------- */
function ajustes() {
  return `<div class="grid2"><section class="panel stack"><h2>Medios de pago</h2>
  <p class="muted" style="margin:0">Cargá la comisión real que te cobra cada medio y en cuántos días te acredita. Se usa para calcular el neto de cada caja.</p>
  <div class="tablewrap"><table><thead><tr><th>Medio</th><th>Comisión %</th><th>Días</th></tr></thead><tbody>
  ${D.medios.map(m => `<tr><td>${esc(m.nombre)}</td><td><input class="num" data-med="comision_pct" data-id="${m.id}" value="${+m.comision_pct}" inputmode="decimal" aria-label="Comisión" ${m.es_efectivo || m.es_cuenta_corriente ? 'disabled' : ''}></td><td><input class="num" data-med="dias_acreditacion" data-id="${m.id}" value="${m.dias_acreditacion}" inputmode="numeric" aria-label="Días" ${m.es_efectivo || m.es_cuenta_corriente ? 'disabled' : ''}></td></tr>`).join('')}
  </tbody></table></div></section>
  <aside class="stack">
  <section class="panel stack"><h2>Usuarios</h2>
  <p class="muted" style="margin:0">Cada persona se crea su cuenta desde la pantalla de inicio y vos la habilitás acá.</p>
  <div class="tablewrap"><table><tbody>${D.usuarios.map(u => `<tr><td>${esc(u.nombre)}${u.id === U.id ? ' <span class="muted">(vos)</span>' : ''}</td>
  <td><select data-usr="rol" data-id="${u.id}" ${u.id === U.id ? 'disabled' : ''} aria-label="Rol"><option value="vendedor" ${u.rol === 'vendedor' ? 'selected' : ''}>Vendedor</option><option value="dueno" ${u.rol === 'dueno' ? 'selected' : ''}>Dueño</option></select></td>
  <td>${u.id === U.id ? '' : `<label class="check"><input type="checkbox" data-usr="activo" data-id="${u.id}" ${u.activo ? 'checked' : ''}> Habilitado</label>`}</td></tr>`).join('')}</tbody></table></div></section>
  <section class="panel stack"><h2>Rubros</h2>
  <p class="muted" style="margin:0">Las categorías de los productos. Al borrar uno, sus productos quedan sin rubro.</p>
  <div class="tablewrap"><table><tbody>${D.rubros.map(r => `<tr><td><input data-rub="${r.id}" value="${esc(r.nombre)}" aria-label="Nombre del rubro"></td><td class="r muted num" style="white-space:nowrap">${D.productos.filter(p => p.rubro_id === r.id).length} prod.</td><td class="r"><button class="link" data-act="rub_del" data-id="${r.id}">Borrar</button></td></tr>`).join('')}</tbody></table></div>
  <div class="row"><div style="flex:3"><input id="rub_n" placeholder="Nuevo rubro" aria-label="Nuevo rubro"></div><button class="btn" style="flex:none" data-act="rub_add">Agregar</button></div></section>
  <section class="panel stack"><h2>Local y ticket</h2>
  <div><label for="cf_n">Nombre del local</label><input id="cf_n" data-cfgtxt="nombre_local" value="${esc(D.config.nombre_local)}"></div>
  <div><label for="cf_p">Pie del ticket</label><input id="cf_p" data-cfgtxt="pie_ticket" value="${esc(D.config.pie_ticket)}"></div>
  <div><label for="cf_i">IVA %</label><input id="cf_i" class="num" data-cfgtxt="iva_pct" value="${+D.config.iva_pct}"></div></section>
  ${cfgCaja()}</aside></div>`;
}

/* ---------------- EVENTOS ---------------- */
async function run(fn) { try { await fn(); } catch (e) { if ($('#dlg').open) { const b = $('#dlgBody'); b.querySelector('.msg.bad')?.remove(); b.insertAdjacentHTML('beforeend', `<div class="msg bad">${esc(e.message)}</div>`); } else toast(e.message, 'bad'); } }
document.addEventListener('click', e => {
  const t = e.target.closest('[data-tab],[data-act]'); if (!t) return;
  if (t.dataset.tab) { tab = t.dataset.tab; msg = null; if (tab === 'cajas') { CJ.lista = null; CJ.sel = null; } return render(); }
  const a = t.dataset.act, id = t.dataset.id, k = t.dataset.k;
  run(async () => {
    switch (a) {
      case 'modoAlta': $('#lnWrap').hidden = false; $('#lbtn').textContent = 'Crear cuenta'; t.hidden = true; return;
      case 'clave': return dlgClave(false);
      case 'clave_ok': { const a = $('#cl1').value, b = $('#cl2').value;
        if (a.length < 6) throw new Error('La contraseña tiene que tener al menos 6 caracteres.');
        if (a !== b) throw new Error('Las dos contraseñas no coinciden.');
        await q(sb.auth.updateUser({ password: a })); $('#dlg').close(); msg = ['ok', 'Contraseña cambiada. La próxima vez entrá con la nueva.']; break; }
      case 'salir': await sb.auth.signOut(); U = null; location.reload(); return;
      case 'add': case 'mas': agregar(k, id); break;
      case 'menos': { const l = cart.find(l => l.k === k && l.id === id); l.q--; if (!l.q) cart = cart.filter(x => x !== l); break; }
      case 'quitar': cart = cart.filter(l => !(l.k === k && l.id === id)); break;
      case 'vaciar': cart = []; pagos = []; desc = { t: '%', v: '' }; bonif = false; motivo = ''; break;
      case 'dq': desc = { t: '%', v: t.dataset.v }; break;
      case 'addpago': pagos.push({ m: '', monto: '' }); break;
      case 'delpago': pagos.splice(+t.dataset.i, 1); break;
      case 'cobrar': return cobrar();
      case 'retirar': return retirar();
      case 'cerrardlg': $('#dlg').close(); break;
      case 'etq_on': etq.on = !etq.on; break;
      case 'etq_uno': document.querySelectorAll('#tprod tbody tr:not([hidden]), #tpromo tbody tr').forEach(r => { if (!(parseInt(etq.cant[r.dataset.id]) > 0)) etq.cant[r.dataset.id] = 1; }); break;
      case 'etq_cero': etq.cant = {}; break;
      case 'etq_print': { if (!totEtq()) throw new Error('Poné cuántas etiquetas querés de al menos un producto.');
        const pr = $('#print'); pr.classList.add('etqs'); pr.innerHTML = etiquetasHTML();
        await Promise.all([...pr.querySelectorAll('img')].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
        window.print(); pr.classList.remove('etqs'); pr.innerHTML = ''; return; }
      case 'imprimir': $('#print').innerHTML = ticketHTML(lastTicket); window.print(); return;
      case 'vert': return ticket(ventaTicket(tkLista().find(v => v.id === id)));
      case 'anular': { const v = D.ventas.find(v => v.id === id);
        return dlg(`<h2>Anular ticket #${v.numero}</h2><p style="margin:0">${v.venta_items.map(i => i.cantidad + '× ' + esc(i.descripcion)).join(', ')} · <b>${fmt(v.total)}</b></p><div><label for="am">Motivo</label><input id="am" placeholder="Ej.: cobré con el medio equivocado"></div><div class="row"><button class="btn" data-act="cerrardlg">Volver</button><button class="btn primary" data-act="anularok" data-id="${v.id}">Anular ticket</button></div>`); }
      case 'anularok': { const m = $('#am').value.trim(); if (!m) return $('#am').focus();
        await q(sb.rpc('anular_venta', { p_venta: id, p_motivo: m })); $('#dlg').close(); await cargar(); msg = ['ok', 'Ticket anulado. El stock volvió y la caja se ajustó.']; break; }
      case 'abrir': await q(sb.rpc('abrir_caja', { p_fondo: money($('#fondo').value) })); await cargar(); msg = ['ok', 'Caja abierta.']; break;
      case 'mov': { const m = money($('#mvm').value); if (!m) return $('#mvm').focus();
        await q(sb.from('caja_movimientos').insert({ caja_id: D.caja.id, tipo: $('#mvt').value, monto: m, detalle: $('#mvd').value.trim() || null, usuario_id: U.id }));
        await cargarCaja(); msg = ['ok', 'Movimiento registrado.']; break; }
      case 'cerrar': { if ($('#contado').value.trim() === '') return $('#contado').focus();
        const cid = D.caja.id, r = await q(sb.rpc('cerrar_caja', { p_contado: money($('#contado').value), p_notas: billetesTxt })); billetesTxt = null;
        await cargar(); msg = ['ok', r.diferencia !== undefined ? `Caja cerrada. Diferencia: ${fmt(r.diferencia)}.` : 'Caja cerrada.']; render(); return verCierre(cid, r); }
      case 'vercierre': return verCierre(id);
      case 'cjver': return abrirCaja(id);
      case 'presup': { const sub = subtotal(), dsc = descuento(), hoy = new Date(), vto = new Date(hoy); vto.setDate(vto.getDate() + 7);
        $('#print').innerHTML = `<div class="c"><img src="logo.png" alt="" class="tlogo"><b>PRESUPUESTO</b><br>${fecha(hoy.toISOString())} ${hora(hoy.toISOString())}${cliente ? '<br>' + esc(D.clientes.find(c => c.id === cliente)?.nombre || '') : ''}</div><hr>
        ${cart.map(l => `${tkNom(nombreL(l))}<div class="l"><span>${l.q} x ${fmt(precioL(l))}</span><span>${fmt(l.q * precioL(l))}</span></div>`).join('')}<hr>
        ${dsc ? `<div class="l"><span>Subtotal</span><span>${fmt(sub)}</span></div><div class="l"><span>Descuento</span><span>-${fmt(dsc)}</span></div>` : ''}
        <div class="l"><b>TOTAL</b><b>${fmt(sub - dsc)}</b></div><hr>
        <div class="c">Válido hasta el ${fecha(vto.toISOString())}<br>Sujeto a disponibilidad de stock<br>No válido como factura</div>`;
        window.print(); return; }
      case 'pm_print': $('#print').innerHTML = `<div class="c"><img src="logo.png" alt="" class="tlogo"><b>PAGOS · ${esc(medNom(PM.medio).toUpperCase())}</b><br>${CJ.mes.split('-').reverse().join('/')}</div><hr>
        ${PM.lista.map(x => `<div class="l"><span>${fecha(x.f)} ${hora(x.f)} ${esc(x.c.replace('Ticket ', '').replace('Cobro cuenta corriente', 'Cta cte'))}</span><span>${fmt(x.m)}</span></div>`).join('')}<hr>
        <div class="l"><b>TOTAL (${PM.lista.length})</b><b>${fmt(PM.lista.reduce((t, x) => t + x.m, 0))}</b></div>`; window.print(); return;
      case 'cjvolver': CJ.sel = null; CJ.det = null; CJ.lista = null; return render();
      case 'cjvert': return ticket(ventaTicket(CJ.det.vs.find(v => v.id === id)));
      case 'sumst': { const p = D.productos.find(x => x.id === id);
        dlg(`<h2>Sumar stock</h2><p style="margin:0"><b>${esc(p.nombre)}</b><br><span class="muted">Stock actual: ${p.stock}</span></p>
        <div><label for="ss_n">Cantidad que entra</label><input id="ss_n" class="num" inputmode="numeric" placeholder="0"></div>
        <div id="ss_t" class="muted"></div>
        <div class="row"><button class="btn" data-act="cerrardlg">Cancelar</button><button class="btn primary" data-act="sumstok" data-id="${id}">Sumar</button></div>`);
        const i = $('#ss_n'); i.focus(); i.oninput = () => { const n = parseInt(i.value) || 0; $('#ss_t').textContent = n ? `Queda en ${p.stock + n}` : ''; };
        i.onkeydown = e => { if (e.key === 'Enter') $('[data-act="sumstok"]').click(); }; return; }
      case 'sumstok': { const n = parseInt($('#ss_n').value) || 0; if (n <= 0) return $('#ss_n').focus();
        const act = (await q(sb.from('productos').select('stock,nombre').eq('id', id)))[0];
        await q(sb.from('productos').update({ stock: act.stock + n }).eq('id', id));
        await q(sb.from('stock_movimientos').insert({ producto_id: id, tipo: 'ajuste', cantidad: n, usuario_id: U.id, nota: 'Ingreso manual' }));
        $('#dlg').close(); await cargar(); msg = ['ok', `${act.nombre}: +${n} (ahora ${act.stock + n}).`]; break; }
      case 'p_xls': { const fil = [...D.productos].map(p => ({ Rubro: rubroDe(p) || 'Sin rubro', Producto: p.nombre, Código: p.codigo_barras || '', Stock: p.stock, 'Costo (con IVA)': Math.round(+p.costo_con_iva || 0), 'Precio venta': Math.round(+p.precio || 0), Vencimiento: p.vencimiento || '' })).sort((a, b) => a.Rubro.localeCompare(b.Rubro) || a.Producto.localeCompare(b.Producto));
        const ws = XLSX.utils.json_to_sheet(fil); ws['!cols'] = [{ wch: 16 }, { wch: 44 }, { wch: 15 }, { wch: 7 }, { wch: 14 }, { wch: 12 }, { wch: 12 }];
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Productos'); XLSX.writeFile(wb, `Productos La Liga del Vino ${new Date().toISOString().slice(0, 10)}.xlsx`); return; }
      case 'vmedio': { const v = tkLista().find(x => x.id === id);
        return dlg(`<h2>Medio de pago · ticket #${v.numero}</h2><p class="muted" style="margin:0">Cambia solo el medio; el monto queda igual. ${tkCaja ? 'La caja ya está cerrada: se recalcula su efectivo esperado y la diferencia.' : ''}</p>
        ${v.venta_pagos.map(p => { const cc = medio(p.medio_pago_id).es_cuenta_corriente; return `<div><label for="vm${p.id}">${fmt(p.monto)}</label><select id="vm${p.id}" data-vp="${p.id}" ${cc ? 'disabled' : ''}>${D.medios.filter(m => cc || !m.es_cuenta_corriente).map(m => `<option value="${m.id}" ${m.id === p.medio_pago_id ? 'selected' : ''}>${esc(m.nombre)}</option>`).join('')}</select>${cc ? '<div class="muted">Cuenta corriente no se puede cambiar: anulá el ticket y hacelo de nuevo.</div>' : ''}</div>`; }).join('')}
        <div class="row"><button class="btn" data-act="cerrardlg">Cancelar</button><button class="btn primary" data-act="vmediook" data-id="${id}">Guardar</button></div>`); }
      case 'vmediook': { const v = tkLista().find(x => x.id === id);
        for (const p of v.venta_pagos) { const sel = $(`[data-vp="${p.id}"]`); if (!sel || sel.disabled || sel.value === p.medio_pago_id) continue;
          const m = medio(sel.value), acr = new Date(v.fecha); acr.setDate(acr.getDate() + (m.dias_acreditacion || 0));
          await q(sb.from('venta_pagos').update({ medio_pago_id: m.id, comision: Math.round(p.monto * (+m.comision_pct || 0)) / 100, fecha_acreditacion: acr.toISOString().slice(0, 10) }).eq('id', p.id)); }
        const cj = (await q(sb.from('cajas').select('*').eq('id', v.caja_id)))[0];
        if (cj && cj.estado === 'cerrada') { const esp = +(await q(sb.rpc('efectivo_esperado', { p_caja: cj.id }))); await q(sb.from('cajas').update({ efectivo_esperado: esp, diferencia: +cj.efectivo_contado - esp }).eq('id', cj.id)); }
        if (tkCaja) tkVentas = await q(sb.from('ventas').select('*,venta_items(*),venta_pagos(*)').eq('caja_id', tkCaja).order('numero', { ascending: false }));
        $('#dlg').close(); await cargar(); msg = ['ok', `Ticket #${v.numero}: medio de pago actualizado.`]; break; }
      case 'cjedit': { const c = D.caja?.id === id ? D.caja : D.cierres.find(x => x.id === id), cer = c.estado === 'cerrada';
        return dlg(`<h2>Editar caja</h2><p class="muted" style="margin:0">Abierta el ${fecha(c.apertura)} ${hora(c.apertura)}${cer ? ` · cerrada el ${fecha(c.cierre)} ${hora(c.cierre)}` : ''}</p>
        <div><label for="cj_f">Fondo inicial (cambio)</label><input id="cj_f" class="num" inputmode="numeric" value="${Math.round(c.fondo_inicial)}"></div>
        ${cer ? `<div><label for="cj_c">Efectivo contado</label><input id="cj_c" class="num" inputmode="numeric" value="${Math.round(c.efectivo_contado)}"></div>` : ''}
        <div class="row"><button class="btn" data-act="cerrardlg">Cancelar</button><button class="btn primary" data-act="cjeditok" data-id="${id}">Guardar</button></div>`); }
      case 'cjeditok': { const c = D.caja?.id === id ? D.caja : D.cierres.find(x => x.id === id), f = money($('#cj_f').value), up = { fondo_inicial: f };
        if (c.estado === 'cerrada') { const esp = +c.efectivo_esperado + f - +c.fondo_inicial, cont = money($('#cj_c').value); Object.assign(up, { efectivo_esperado: esp, efectivo_contado: cont, diferencia: cont - esp }); }
        await q(sb.from('cajas').update(up).eq('id', id)); $('#dlg').close(); await cargar(); if (CJ.sel === id) await abrirCaja(id); msg = ['ok', 'Caja actualizada.']; break; }
      case 'cjdel': { const vs = await q(sb.from('ventas').select('id,anulada').eq('caja_id', id)), act = vs.filter(v => !v.anulada).length;
        if (act) return dlg(`<h2>No se puede eliminar</h2><p style="margin:0">Esta caja tiene ${act} ${act === 1 ? 'venta' : 'ventas'}. Primero anulalas en <b>Tickets del día</b> (así vuelve el stock) y después eliminala.</p><div class="row"><button class="btn primary" data-act="cerrardlg">Entendido</button></div>`);
        return dlg(`<h2>¿Eliminar esta caja?</h2><p style="margin:0">Se borran la caja, sus movimientos de efectivo${vs.length ? ` y ${vs.length} tickets anulados` : ''}. No se puede deshacer.</p><div class="row"><button class="btn" data-act="cerrardlg">Cancelar</button><button class="btn primary" data-act="cjdelok" data-id="${id}">Sí, eliminar</button></div>`); }
      case 'cjdelok': { const vs = (await q(sb.from('ventas').select('id').eq('caja_id', id))).map(v => v.id), ms = (await q(sb.from('caja_movimientos').select('id').eq('caja_id', id))).map(m => m.id);
        if (vs.length) await q(sb.from('cuenta_corriente').delete().in('venta_id', vs));
        await q(sb.from('cuenta_corriente').delete().eq('caja_id', id));
        if (ms.length) await q(sb.from('gastos').delete().in('caja_movimiento_id', ms));
        await q(sb.from('caja_movimientos').delete().eq('caja_id', id));
        await q(sb.from('ventas').delete().eq('caja_id', id));
        await q(sb.from('cajas').delete().eq('id', id));
        $('#dlg').close(); tkCaja = ''; await cargar(); msg = ['ok', 'Caja eliminada.']; break; }
      case 'p_lista': { const ids = [...document.querySelectorAll('#tprod tbody tr:not([hidden])')].map(r => r.dataset.id), ps = ids.map(i => D.productos.find(p => p.id === i)).filter(Boolean);
        if (!ps.length) return toast('No hay productos en la lista.', 'bad');
        const rub = pfil.rubro === '_sin' ? 'Sin rubro' : pfil.rubro;
        const tit = [rub, fpTxt].filter(Boolean).join(' · ') || 'Productos';
        $('#print').innerHTML = `<div class="c"><img src="logo.png" alt="" class="tlogo"><b>${esc(tit.toUpperCase())}</b><br>${ps.length} productos · ${fecha(new Date().toISOString())}</div><hr>
        ${ps.map((p, i) => `<div class="l"><span>${i + 1}. ${esc(p.nombre)}</span><span style="white-space:nowrap">${fmt(p.precio)}</span></div>`).join('')}<hr><div class="c">Precios sujetos a cambio</div>`;
        window.print(); return; }
      case 'cierreprint': $('#print').innerHTML = cierreHTML(lastCierre); window.print(); return;
      case 'nuevo': return editar(null);
      case 'editar': return editar(id);
      case 'guardar': return guardarProducto(id);
      case 'borrarprod': await q(sb.from('productos').update({ activo: false }).eq('id', id)); $('#dlg').close(); await cargar(); msg = ['ok', 'Producto dado de baja.']; break;
      case 'ncombo': return editCombo(null);
      case 'ecombo': return editCombo(id);
      case 'kadd': ce.items.push({ pid: D.productos[0].id, q: 1 }); return drawCombo();
      case 'kdel': ce.items.splice(+t.dataset.i, 1); return drawCombo();
      case 'kguardar': return guardarCombo();
      case 'kborrar': await q(sb.from('promociones').update({ activa: false }).eq('id', ce.id)); $('#dlg').close(); await cargar(); msg = ['ok', 'Promoción dada de baja.']; break;
      case 'pagocc': { const c = D.clientes.find(c => c.id === id), m = Math.min(money($('#cp_' + id).value), +c.saldo); if (!m) return $('#cp_' + id).focus();
        const med = $('#cm_' + id).value;
        await q(sb.rpc('cobrar_cuenta_corriente', { p_cliente: id, p_monto: m, p_medio: med })); await cargar(); msg = ['ok', `Cobro de ${fmt(m)} registrado.`];
        const sal = +(D.clientes.find(x => x.id === id)?.saldo ?? (c.saldo - m));
        lastRecibo = { cliente: c.nombre, monto: m, medio: medio(med).nombre, saldo: sal, fecha: new Date().toISOString() };
        render(); return dlg(`<h2>Pago registrado</h2><div class="ticket">${reciboHTML(lastRecibo)}</div><div class="row"><button class="btn" data-act="cerrardlg">Listo</button><button class="btn primary" data-act="ccprint">Imprimir recibo</button></div>`); }
      case 'ccprint': $('#print').innerHTML = reciboHTML(lastRecibo); window.print(); return;
      case 'cchist': return dlgHistorial(id);
      case 'cchprint': $('#print').innerHTML = histHTML; window.print(); return;
      case 'addcli': { const nm = $('#nc').value.trim(); if (!nm) return $('#nc').focus();
        await q(sb.from('clientes').insert({ nombre: nm, telefono: $('#nt').value.trim() || null, limite_credito: dueno() ? money($('#nl').value) : 0 }));
        D.clientes = await q(sb.from('clientes_saldo').select('*').order('nombre')); msg = ['ok', 'Cliente agregado.']; break; }
      case 'rub_add': { const n = $('#rub_n').value.trim(); if (!n) return $('#rub_n').focus(); await q(sb.from('rubros').insert({ nombre: n })); await cargar(); msg = ['ok', 'Rubro agregado.']; break; }
      case 'rub_del': { const r = D.rubros.find(x => x.id === id), n = D.productos.filter(p => p.rubro_id === id).length;
        return dlg(`<h2>¿Borrar el rubro «${esc(r.nombre)}»?</h2><p style="margin:0">${n ? `Sus ${n} productos quedan sin rubro (no se borran).` : 'No tiene productos.'}</p><div class="row"><button class="btn" data-act="cerrardlg">Cancelar</button><button class="btn primary" data-act="rub_del2" data-id="${id}">Borrar</button></div>`); }
      case 'rub_del2': await q(sb.from('productos').update({ rubro_id: null }).eq('rubro_id', id)); await q(sb.from('rubros').delete().eq('id', id)); $('#dlg').close(); await cargar(); msg = ['ok', 'Rubro borrado.']; break;
      case 'addperf': await q(sb.from('perfiles_ganancia').insert({ nombre: 'Nuevo perfil ' + (D.perfiles.length + 1), porcentaje: 25, redondeo: 100 })); await cargar(); break;
      case 'delperf': await q(sb.from('perfiles_ganancia').delete().eq('id', id)); await cargar(); break;
      default: return;
    }
    render();
  });
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'contado') { billetesTxt = null; return cajaFinal(); }
  if (t.dataset.bill) return contarBilletes();
  if (t.id === 'scan') { qtxt = t.value; const pos = t.selectionStart; render(); const i = $('#scan'); i.setSelectionRange(pos, pos); return; }
  if (t.id === 'dv') { desc.v = t.value; const pos = t.selectionStart; render(); const i = $('#dv'); i.focus(); i.setSelectionRange(pos, pos); return; }
  if (t.dataset.pago === 'monto') { pagos[+t.dataset.i].monto = t.value; return; }
  if (t.id === 'motivo') { motivo = t.value; return; }
  if (t.dataset.ce) { ce[t.dataset.ce] = t.value; return; }
  if (t.id === 'fp') { const v = fpTxt = sinT(t.value); document.querySelectorAll('#tprod tbody tr').forEach(r => r.hidden = !coincide(r.dataset.txt, v)); }
  if (t.dataset.etq) { etq.cant[t.dataset.etq] = t.value; const b = $('#etq_btn'); if (b) b.textContent = `Imprimir ${totEtq()} etiquetas`; }
});
document.addEventListener('change', e => {
  const t = e.target, id = t.dataset.id;
  if (t.dataset.pago === 'm') { pagos[+t.dataset.i].m = t.value; return render(); }
  if (t.dataset.pago === 'monto') return render();
  if (t.id === 'cli') { cliente = t.value; return; }
  if (t.id === 'cj_mes') { CJ.mes = t.value || CJ.mes; CJ.lista = null; if (PM.medio) cargarPagos().catch(e => toast(e.message, 'bad')); return render(); }
  if (t.id === 'pm_m') { PM.medio = t.value; PM.lista = null; render(); return cargarPagos().catch(e => toast(e.message, 'bad')); }
  if (t.id === 'tk_c') { tkCaja = t.value; if (!tkCaja) return render(); return q(sb.from('ventas').select('*,venta_items(*),venta_pagos(*)').eq('caja_id', tkCaja).order('numero', { ascending: false })).then(v => { tkVentas = v; render(); }).catch(e => toast(e.message, 'bad')); }
  if (t.id === 'dt') { desc.t = t.value; return render(); }
  if (t.id === 'etq_tam') { etq.tam = t.value; return; }
  if (t.id === 'pf_r' || t.id === 'pf_o') { pfil[t.id === 'pf_r' ? 'rubro' : 'orden'] = t.value; return render(); }
  if (t.id === 'bonif') { bonif = t.checked; return render(); }
  if (t.id === 'retiro') { retiro = t.checked; return render(); }
  if (t.dataset.ci) { ce.items[+t.dataset.i][t.dataset.ci] = t.value; return drawCombo(); }
  if (t.dataset.ce === 'precio') return drawCombo();
  run(async () => {
    if (t.dataset.cfg) { await q(sb.from('config').update({ [t.dataset.cfg]: t.checked }).eq('id', true)); D.config[t.dataset.cfg] = t.checked; msg = ['ok', 'Opción guardada.']; }
    else if (t.dataset.cfgtxt) { const v = t.dataset.cfgtxt === 'iva_pct' ? dec(t.value) : t.value.trim(); await q(sb.from('config').update({ [t.dataset.cfgtxt]: v }).eq('id', true)); await cargar(); msg = ['ok', 'Guardado.']; }
    else if (t.dataset.perf) { const f = t.dataset.perf, v = f === 'nombre' ? t.value.trim() : dec(t.value); await q(sb.from('perfiles_ganancia').update({ [f]: v }).eq('id', id)); await cargar(); msg = ['ok', 'Perfil actualizado. Los precios se recalcularon.']; }
    else if (t.dataset.med) { await q(sb.from('medios_pago').update({ [t.dataset.med]: dec(t.value) }).eq('id', id)); await cargar(); msg = ['ok', 'Medio de pago actualizado.']; }
    else if (t.dataset.usr) { await q(sb.from('usuarios').update({ [t.dataset.usr]: t.type === 'checkbox' ? t.checked : t.value }).eq('id', id)); await cargar(); msg = ['ok', 'Usuario actualizado.']; }
    else if (t.dataset.rub) { const n = t.value.trim(); if (!n) return render(); await q(sb.from('rubros').update({ nombre: n }).eq('id', t.dataset.rub)); await cargar(); msg = ['ok', 'Rubro renombrado.']; }
    else if (t.dataset.lim) { await q(sb.from('clientes').update({ limite_credito: money(t.value) }).eq('id', t.dataset.lim)); D.clientes = await q(sb.from('clientes_saldo').select('*').order('nombre')); msg = ['ok', 'Límite actualizado.']; }
    else return;
    render();
  });
});
document.addEventListener('keydown', e => {
  if (e.ctrlKey && e.shiftKey && (e.key === 'M' || e.key === 'm') && U && dueno()) { e.preventDefault(); return toggleAvanzado(); }
  if (e.target.id !== 'scan' || e.key !== 'Enter') return;
  e.preventDefault(); const v = qtxt.trim(); if (!v) return;
  const p = D.catalogo.find(p => p.codigo_barras === v), c = D.promos.find(c => c.codigo && c.codigo.toLowerCase() === v.toLowerCase());
  const b = !p && !c && !/^\d+$/.test(v) ? buscar(v)[0] : null, hit = p ? { k: 'p', id: p.id } : c ? { k: 'c', id: c.id } : b;
  if (hit) agregar(hit.k, hit.id); else { msg = ['bad', `No encontré el código ${v}. Revisalo o cargalo en Productos.`]; qtxt = ''; }
  render();
});
sb.auth.onAuthStateChange(ev => {
  if (ev === 'SIGNED_OUT') { U = null; pantallaLogin(); }
  if (ev === 'PASSWORD_RECOVERY') setTimeout(() => dlgClave(true), 800);   // entró con el link de "recuperar contraseña"
});
function dlgClave(recupero) {
  dlg(`<h2>${recupero ? 'Elegí tu contraseña nueva' : 'Cambiar contraseña'}</h2>
  ${recupero ? '<p class="muted" style="margin:0">Entraste con el link de recuperación. Poné una contraseña nueva para la próxima vez.</p>' : ''}
  <div><label for="cl1">Contraseña nueva</label><input id="cl1" type="password" autocomplete="new-password" minlength="6"></div>
  <div><label for="cl2">Repetila</label><input id="cl2" type="password" autocomplete="new-password" minlength="6"></div>
  <div class="row"><button class="btn" data-act="cerrardlg">Cancelar</button><button class="btn primary" data-act="clave_ok">Guardar contraseña</button></div>`);
  $('#cl1').focus();
}
window.addEventListener('DOMContentLoaded', iniciar);   // espera a que carguen todos los scripts
document.addEventListener('dblclick', e => { if (e.target.closest('#marca') && U && dueno()) { getSelection().removeAllRanges(); toggleAvanzado(); } });
