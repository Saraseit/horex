// Caja de pagos (pedido del usuario, 4 dic 2026):
// · Una caja por semana pagada, para las tres cuentas (horas extra, desayuno y cena, almuerzo).
// · Se paga por persona: todo lo de la semana en una sola entrega, exacta.
// · Sólo el supervisor la opera; los demás la consultan.
// · La app sugiere qué billetes y monedas dar a cada quien para que alcance el cambio para todos los demás.
// Las piezas son { "1000": 3, "20": 1 }: claves de texto, como viajan en JSON y se guardan en la base.
// Todo aquí es puro (con pruebas en caja.test.js); la base vuelve a revisar montos y existencias.

export const DENOMINACIONES = [
  { valor: 1000, tipo: 'Billete' },
  { valor: 500, tipo: 'Billete' },
  { valor: 200, tipo: 'Billete' },
  { valor: 100, tipo: 'Billete' },
  { valor: 50, tipo: 'Billete' },
  { valor: 20, tipo: 'Billete o moneda' },
  { valor: 10, tipo: 'Moneda' },
  { valor: 5, tipo: 'Moneda' },
  { valor: 2, tipo: 'Moneda' },
  { valor: 1, tipo: 'Moneda' },
];
export const VALORES = DENOMINACIONES.map((d) => d.valor);

/** Tipos de movimiento: cómo afecta cada uno a lo que hay en la caja. ARQUEO sólo registra un conteo. */
export const MOVIMIENTOS = {
  ENTRADA: { titulo: 'Entrada de efectivo', signo: 1 },
  SALIDA: { titulo: 'Salida de efectivo', signo: -1 },
  PAGO: { titulo: 'Pago', signo: -1 },
  AJUSTE: { titulo: 'Ajuste por conteo', signo: 1 },
  ARQUEO: { titulo: 'Conteo de caja', signo: 0 },
};

const n = (piezas, v) => Number(piezas?.[v] ?? piezas?.[String(v)] ?? 0) || 0;

/** Sólo denominaciones válidas y cantidades distintas de cero. */
export function limpiar(piezas) {
  const r = {};
  for (const v of VALORES) {
    const c = n(piezas, v);
    if (c) r[v] = c;
  }
  return r;
}

export const montoDe = (piezas) => VALORES.reduce((a, v) => a + v * n(piezas, v), 0);
export const contarPiezas = (piezas) => VALORES.reduce((a, v) => a + Math.abs(n(piezas, v)), 0);

/** a + signo·b, por denominación. */
export function combinar(a, b, signo = 1) {
  const r = {};
  for (const v of VALORES) r[v] = n(a, v) + signo * n(b, v);
  return limpiar(r);
}

/** "3 × $1,000 · 1 × $20" (de mayor a menor). */
export function textoPiezas(piezas) {
  const partes = VALORES.filter((v) => n(piezas, v)).map((v) => `${n(piezas, v)} × $${v.toLocaleString('es-MX')}`);
  return partes.join(' · ') || 'Sin piezas';
}

/** Lo que debe haber en la caja según los movimientos vigentes (no anulados). */
export function saldo(movimientos) {
  let r = {};
  for (const m of movimientos) {
    if (m.anulado_at) continue;
    const signo = MOVIMIENTOS[m.tipo]?.signo ?? 0;
    if (signo) r = combinar(r, m.piezas, signo);
  }
  return r;
}

/**
 * Formas exactas de juntar `monto` con lo que hay, empezando por la que usa los billetes más grandes
 * (la que menos cambio chico gasta). Sin solución, no devuelve nada.
 */
export function* composiciones(monto, inventario) {
  if (!Number.isInteger(monto) || monto <= 0) return;
  const disp = VALORES.map((v) => Math.max(0, n(inventario, v)));
  // capacidad[i]: lo máximo que se junta con las denominaciones de i en adelante.
  const capacidad = [...VALORES.map(() => 0), 0];
  for (let i = VALORES.length - 1; i >= 0; i--) capacidad[i] = capacidad[i + 1] + VALORES[i] * disp[i];
  const imposible = new Set();
  const cuenta = VALORES.map(() => 0);

  function* buscar(i, resto) {
    if (resto === 0) {
      const piezas = {};
      VALORES.forEach((v, j) => { if (cuenta[j]) piezas[v] = cuenta[j]; });
      yield piezas;
      return true;
    }
    if (i === VALORES.length || resto > capacidad[i]) return false;
    const clave = i * 1e7 + resto;
    if (imposible.has(clave)) return false;
    let alguna = false;
    for (let k = Math.min(disp[i], Math.floor(resto / VALORES[i])); k >= 0; k--) {
      cuenta[i] = k;
      if (yield* buscar(i + 1, resto - k * VALORES[i])) alguna = true;
    }
    cuenta[i] = 0;
    if (!alguna) imposible.add(clave);
    return alguna;
  }
  yield* buscar(0, monto);
}

export const primeraComposicion = (monto, inventario) => composiciones(monto, inventario).next().value ?? null;

// Órdenes para repartir: primero los montos grandes, o primero los que necesitan más cambio chico.
const ORDENES = [
  (a, b) => b.monto - a.monto,
  (a, b) => (b.monto % 100) - (a.monto % 100) || b.monto - a.monto,
];

/**
 * Reparte lo que hay entre varios pagos [{ id, monto }]. Prueba dos órdenes y se queda con el que deja
 * menos pagos sin cambio exacto. → { asignados: [{ id, monto, piezas }], sinCambio: [{ id, monto }], restante }
 */
export function planificar(pagos, inventario) {
  let mejor = null;
  for (const orden of ORDENES) {
    let restante = limpiar(inventario);
    const asignados = [];
    const sinCambio = [];
    for (const p of [...pagos].sort(orden)) {
      const piezas = primeraComposicion(p.monto, restante);
      if (piezas) {
        asignados.push({ ...p, piezas });
        restante = combinar(restante, piezas, -1);
      } else {
        sinCambio.push(p);
      }
    }
    if (!mejor || sinCambio.length < mejor.sinCambio.length) mejor = { asignados, sinCambio, restante };
    if (!sinCambio.length) break;
  }
  return mejor;
}

/**
 * Qué darle a una persona sin dejar a nadie más sin cambio exacto.
 * 1. Las primeras formas (billetes grandes primero) que dejen cambio para todos los demás pendientes.
 * 2. Si ninguna de esas sirve, la que le toca en un reparto de todos juntos.
 * 3. Si con lo que hay no alcanza para todos, la de billetes grandes, avisando a quiénes no les alcanzaría.
 * → { piezas, seguro, sinCambio: [{ id, monto }] } o null si ni a esta persona se le puede pagar exacto.
 */
export function sugerirPago(monto, inventario, otros, { intentos = 8 } = {}) {
  const primera = primeraComposicion(monto, inventario);
  if (!primera) return null;
  const yo = Symbol('yo');
  const juntos = planificar([{ id: yo, monto }, ...otros], inventario);
  // Si ni repartiendo todo junto alcanza, ninguna otra forma lo arregla: billetes grandes y aviso.
  if (juntos.sinCambio.length) {
    return { piezas: primera, seguro: false, sinCambio: planificar(otros, combinar(inventario, primera, -1)).sinCambio };
  }
  let i = 0;
  for (const piezas of composiciones(monto, inventario)) {
    if (!planificar(otros, combinar(inventario, piezas, -1)).sinCambio.length) return { piezas, seguro: true, sinCambio: [] };
    if (++i >= intentos) break;
  }
  return { piezas: juntos.asignados.find((a) => a.id === yo).piezas, seguro: true, sinCambio: [] };
}

/** Billetes y monedas ideales para pagar exacto cada monto (lo que conviene pedir al banco). */
export function necesidadIdeal(montos) {
  const r = {};
  for (const m of montos) {
    let resto = Math.round(m);
    for (const v of VALORES) {
      const k = Math.floor(resto / v);
      if (k) r[v] = (r[v] ?? 0) + k;
      resto -= k * v;
    }
  }
  return r;
}

/**
 * Qué falta pedir para pagar todo lo pendiente: lo ideal menos lo que ya hay, por denominación.
 * Los billetes grandes que sobran se pueden cambiar por chicos; por eso sólo se cuentan los que faltan.
 */
export function faltaPedir(pendientes, inventario) {
  const ideal = necesidadIdeal(pendientes);
  const r = {};
  for (const v of VALORES) {
    const falta = n(ideal, v) - n(inventario, v);
    if (falta > 0) r[v] = falta;
  }
  return r;
}

/**
 * Estado de pago de cada empleado en la semana: [{ empleado_id, nombre, he, dc, al, total, pagado, porPagar, pagos }].
 * porPagar < 0 = se le pagó de más (se editaron o borraron registros después del pago).
 */
export function cuentasPorPersona(registros, movimientos) {
  const mapa = new Map();
  const de = (id, nombre) => {
    if (!mapa.has(id)) mapa.set(id, { empleado_id: id, nombre, he: 0, dc: 0, al: 0, total: 0, pagado: 0, pagos: [] });
    return mapa.get(id);
  };
  for (const r of registros) {
    const p = de(r.empleado_id, r.nombre);
    p.he += Number(r.importe_he) || 0;
    p.dc += (Number(r.importe_desayuno) || 0) + (Number(r.importe_cena) || 0);
    p.al += Number(r.importe_almuerzo) || 0;
    p.total += Number(r.total) || 0;
  }
  for (const m of movimientos) {
    if (m.tipo !== 'PAGO' || m.anulado_at) continue;
    const p = de(m.empleado_id, m.empleado_nombre);
    p.pagado += Number(m.monto);
    p.pagos.push(m);
  }
  return [...mapa.values()]
    .map((p) => ({ ...p, total: redondear(p.total), porPagar: redondear(p.total - p.pagado) }))
    .filter((p) => p.total > 0 || p.pagado > 0);
}

const redondear = (x) => Math.round(x * 100) / 100;

/** Resumen para los indicadores y avisos de la caja. */
export function resumenCaja(registros, movimientos) {
  const personas = cuentasPorPersona(registros, movimientos);
  const enCaja = saldo(movimientos);
  const pendientes = personas.filter((p) => p.porPagar > 0);
  const porPagar = redondear(pendientes.reduce((a, p) => a + p.porPagar, 0));
  const efectivo = montoDe(enCaja);
  const vigentes = movimientos.filter((m) => !m.anulado_at);
  const suma = (tipo) => vigentes.filter((m) => m.tipo === tipo).reduce((a, m) => a + Number(m.monto), 0);
  const plan = planificar(pendientes.map((p) => ({ id: p.empleado_id, monto: p.porPagar })), enCaja);
  return {
    personas,
    enCaja,
    efectivo,
    total: redondear(personas.reduce((a, p) => a + p.total, 0)),
    pagado: redondear(personas.reduce((a, p) => a + p.pagado, 0)),
    porPagar,
    pagadas: personas.filter((p) => p.porPagar <= 0 && p.pagado > 0).length,
    pendientes: pendientes.length,
    deMas: personas.filter((p) => p.porPagar < 0),
    entradas: suma('ENTRADA'),
    salidas: suma('SALIDA'),
    ajustes: suma('AJUSTE'),
    alTerminar: redondear(efectivo - porPagar), // > 0 sobra, < 0 falta
    // Pendientes a los que no les alcanzaría el cambio exacto y qué piezas faltan para ellos.
    sinCambio: plan.sinCambio,
    faltaPedir: faltaPedir(plan.sinCambio.map((p) => p.monto), plan.restante),
    ideal: necesidadIdeal(pendientes.map((p) => p.porPagar)),
    ultimoArqueo: [...vigentes].reverse().find((m) => m.tipo === 'ARQUEO') ?? null,
  };
}
