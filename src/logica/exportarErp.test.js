import { describe, expect, it } from 'vitest';
import { EMPLEADOS_PRUEBA, TIPOS_PRUEBA, generarRegistrosPrueba } from '../datos/datosPrueba.js';
import { sumar } from './agregados.js';
import { aTSV, datosExport, fechaErp } from './exportar.js';
import { CUENTA_ALIMENTOS, CUENTA_HORAS, filasErp, paraErp, textoPeriodo } from './exportarErp.js';
import { completarRegistro } from './reglas.js';

const semana41 = generarRegistrosPrueba().map(completarRegistro).filter((r) => r.semana === 41);
const empleados = [
  { id: 1, nombre: 'Jorge Andrés García de León' },
  { id: 2, nombre: 'Gerardo José Itzá Poot' },
];
/** Registro de la semana 43 de 2026 (19–25 oct) con solo los campos que usa el ERP. */
const reg = (o) => completarRegistro({
  id: Math.random(), empleado_id: 1, fecha: '2026-10-20', tipo_clave: null, horas: 0, tarifa_aplicada: 0,
  desayuno: false, almuerzo: false, cena: false, monto_desayuno: 60, monto_almuerzo: 60, monto_cena: 70, contrato: '0', ...o,
});

describe('formato ERP', () => {
  it('periodo como en el ERP, también cuando la semana cruza de mes o de año', () => {
    expect(textoPeriodo({ anio: 2026, semana: 43 })).toBe('DEL 19 AL 25 OCTUBRE 2026 PERIODO 43');
    expect(textoPeriodo({ anio: 2026, semana: 44 })).toBe('DEL 26 OCTUBRE AL 1 NOVIEMBRE 2026 PERIODO 44');
    expect(textoPeriodo({ anio: 2026, semana: 53 })).toBe('DEL 28 DICIEMBRE 2026 AL 3 ENERO 2027 PERIODO 53');
    expect(fechaErp('2026-10-28')).toBe('28-oct-26');
    expect(paraErp('  Jorge Andrés  García ')).toBe('JORGE ANDRES GARCIA');
  });

  it('horas en una fila, almuerzos por empleado y contrato, desayunos y cenas en una fila', () => {
    const registros = [
      reg({ tipo_clave: 'NORMAL_LOCAL', horas: 2, tarifa_aplicada: 60, desayuno: true }),
      reg({ fecha: '2026-10-21', tipo_clave: 'ESPECIAL_LOCAL', horas: 1, tarifa_aplicada: 80, cena: true }),
      reg({ almuerzo: true, contrato: '17102', actividad: 'Montaje' }),
      reg({ fecha: '2026-10-22', almuerzo: true, contrato: '17102', actividad: 'desmontaje' }),
      reg({ fecha: '2026-10-23', almuerzo: true, contrato: '17217' }),
      reg({ empleado_id: 2, almuerzo: true }),
    ];
    const filas = filasErp({ registros, empleados, fecha: '2026-10-28', propietario: 'Mirián Dzul' });
    expect(filas).toEqual([
      ['2026-10-28', 'EFECTIVO', 200, CUENTA_HORAS, 'MID - ND - HORAS EXTRAS PERSONAL FIJA Y EVENTUALES DEL 19 AL 25 OCTUBRE 2026 PERIODO 43', 0, 'MIRIAN'],
      ['2026-10-28', 'EFECTIVO', 60, CUENTA_ALIMENTOS, 'MID - ND - ALMUERZO GERARDO JOSE ITZA POOT DEL 19 AL 25 OCTUBRE 2026 PERIODO 43', 0, 'MIRIAN'],
      ['2026-10-28', 'EFECTIVO', 120, CUENTA_ALIMENTOS, 'MID - ND - ALMUERZO JORGE ANDRES GARCIA DE LEON DEL 19 AL 25 OCTUBRE 2026 PERIODO 43 MONTAJE Y DESMONTAJE', 17102, 'MIRIAN'],
      ['2026-10-28', 'EFECTIVO', 60, CUENTA_ALIMENTOS, 'MID - ND - ALMUERZO JORGE ANDRES GARCIA DE LEON DEL 19 AL 25 OCTUBRE 2026 PERIODO 43', 17217, 'MIRIAN'],
      ['2026-10-28', 'EFECTIVO', 130, CUENTA_ALIMENTOS, 'MID - ND - DESAYUNOS Y CENAS PERSONAL FIJA Y EVENTUAL DEL 19 AL 25 OCTUBRE 2026 PERIODO 43', 0, 'MIRIAN'],
    ]);
  });

  it('una semana sin almuerzos ni horas no inventa filas; varias semanas van en orden', () => {
    const registros = [
      reg({ fecha: '2026-10-27', desayuno: true }),
      reg({ fecha: '2026-10-20', tipo_clave: 'NORMAL_LOCAL', horas: 1, tarifa_aplicada: 60 }),
    ];
    const filas = filasErp({ registros, empleados, fecha: '2026-11-03', propietario: 'Mirian Dzul' });
    expect(filas.map((f) => f[4])).toEqual([
      'MID - ND - HORAS EXTRAS PERSONAL FIJA Y EVENTUALES DEL 19 AL 25 OCTUBRE 2026 PERIODO 43',
      'MID - ND - DESAYUNOS Y CENAS PERSONAL FIJA Y EVENTUAL DEL 26 OCTUBRE AL 1 NOVIEMBRE 2026 PERIODO 44',
    ]);
  });

  it('con los datos de la demo cuadra con la semana y se copia con fechas del ERP', () => {
    const d = datosExport({ registros: semana41, empleados: EMPLEADOS_PRUEBA, tipos: TIPOS_PRUEBA, formato: 'erp', fecha: '2026-10-13', propietario: 'Mirian Dzul' });
    const s = sumar(semana41);
    expect(d.encabezados).toEqual(['FECHA_M', 'CONCEPTO', 'CARGO', 'CLIENTE O GASTO EN', 'REF', 'ID_EVENTO', 'PROPIETARIO']);
    expect(d.filas[0][2]).toBe(s.he);
    expect(d.filas.reduce((t, f) => t + f[2], 0)).toBe(s.total);
    expect(d.filas.filter((f) => f[4].includes('ALMUERZO')).reduce((t, f) => t + f[2], 0)).toBe(s.impAlmuerzos);
    expect(aTSV(d).split('\n')[1].split('\t').slice(0, 2)).toEqual(['13-oct-26', 'EFECTIVO']);
  });
});
