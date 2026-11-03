// Formato para registrar ProHorex en el ERP de la empresa (pedido del usuario, 3 nov 2026), por semana:
// · Horas extra: una sola fila con el total de la semana (el detalle vive en ProHorex).
// · Almuerzos: una fila por empleado y contrato; cada una es gasto de ese contrato (ID_EVENTO).
// · Desayunos y cenas: una sola fila con el total de la semana.
import { diasDeSemana } from './fechas.js';

export const CUENTA_HORAS = '100 - A11.1 - HORAS EXTRA PERSONAL EN SERVICIO';
export const CUENTA_ALIMENTOS = '100 - A11.2 - ALIMENTOS EN HORAS EXTRA PERSONAL EN SERVICIO';
const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

/** Mayúsculas sin acentos, como se captura en el ERP. */
export const paraErp = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

/** "DEL 19 AL 25 OCTUBRE 2026 PERIODO 43"; si cruza mes o año: "DEL 26 OCTUBRE AL 1 NOVIEMBRE 2026 PERIODO 44". */
export function textoPeriodo({ anio, semana }) {
  const dias = diasDeSemana(anio, semana);
  const [a1, m1, d1] = dias[0].split('-').map(Number);
  const [a2, m2, d2] = dias[6].split('-').map(Number);
  let rango;
  if (a1 !== a2) rango = `DEL ${d1} ${MESES[m1 - 1]} ${a1} AL ${d2} ${MESES[m2 - 1]} ${a2}`;
  else if (m1 !== m2) rango = `DEL ${d1} ${MESES[m1 - 1]} AL ${d2} ${MESES[m2 - 1]} ${a2}`;
  else rango = `DEL ${d1} AL ${d2} ${MESES[m2 - 1]} ${a2}`;
  return `${rango} PERIODO ${semana}`;
}

/** El contrato va como número si lo es (17106 → 17,106 en Excel); "0" o vacío → 0. */
const idEvento = (contrato) => {
  const c = String(contrato ?? '').trim();
  if (!c || c === '0') return 0;
  return /^\d+$/.test(c) ? Number(c) : c;
};

/**
 * Filas del ERP: [FECHA_M, CONCEPTO, CARGO, CLIENTE O GASTO EN, REF, ID_EVENTO, PROPIETARIO].
 * fecha: día de la descarga (ISO); propietario: quien descarga (su primer nombre, como "MIRIAN").
 */
export function filasErp({ registros, empleados, fecha, propietario }) {
  const nombre = new Map(empleados.map((e) => [e.id, e.nombre]));
  const prop = paraErp(String(propietario ?? '').split(/\s+/)[0]);
  const fila = (cargo, cuenta, ref, evento = 0) => [fecha, 'EFECTIVO', Math.round(cargo * 100) / 100, cuenta, ref, evento, prop];

  const semanas = new Map();
  for (const r of registros) {
    const clave = `${r.anio_iso}-${String(r.semana).padStart(2, '0')}`;
    if (!semanas.has(clave)) semanas.set(clave, { anio: r.anio_iso, semana: r.semana, lista: [] });
    semanas.get(clave).lista.push(r);
  }

  const filas = [];
  for (const [, s] of [...semanas.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const periodo = textoPeriodo(s);
    const he = s.lista.reduce((t, r) => t + Number(r.importe_he), 0);
    if (he > 0) filas.push(fila(he, CUENTA_HORAS, `MID - ND - HORAS EXTRAS PERSONAL FIJA Y EVENTUALES ${periodo}`));

    // Almuerzos por empleado y contrato; las actividades distintas se juntan con " Y ".
    const almuerzos = new Map();
    for (const r of s.lista.filter((x) => x.almuerzo && Number(x.importe_almuerzo) > 0)) {
      const contrato = String(r.contrato ?? '0').trim() || '0';
      const clave = `${r.empleado_id}|${contrato}`;
      if (!almuerzos.has(clave)) almuerzos.set(clave, { empleado: nombre.get(r.empleado_id) ?? r.nombre, contrato, importe: 0, actividades: [] });
      const g = almuerzos.get(clave);
      g.importe += Number(r.importe_almuerzo);
      const act = paraErp(r.actividad);
      if (act && !g.actividades.includes(act)) g.actividades.push(act);
    }
    [...almuerzos.values()]
      .sort((a, b) => a.empleado.localeCompare(b.empleado, 'es') || a.contrato.localeCompare(b.contrato, 'es', { numeric: true }))
      .forEach((g) => {
        const actividad = g.actividades.length ? ` ${g.actividades.join(' Y ')}` : '';
        filas.push(fila(g.importe, CUENTA_ALIMENTOS, `MID - ND - ALMUERZO ${paraErp(g.empleado)} ${periodo}${actividad}`, idEvento(g.contrato)));
      });

    const desayunosCenas = s.lista.reduce((t, r) => t + Number(r.importe_desayuno) + Number(r.importe_cena), 0);
    if (desayunosCenas > 0) filas.push(fila(desayunosCenas, CUENTA_ALIMENTOS, `MID - ND - DESAYUNOS Y CENAS PERSONAL FIJA Y EVENTUAL ${periodo}`));
  }
  return filas;
}
