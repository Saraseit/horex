import { describe, expect, it } from 'vitest';
import {
  desplazarSemana, diasDeSemana, esDomingo, etiquetaSemana, fechasDeSemanas, hoyMerida, indiceDia, lunesDeSemana,
  mesAnterior, mesDeSemana, nombreMes, rangoSemanaTexto, semanaCaptura, semanaDePago, semanaISO, semanaPago, semanasDelMes,
  semanasEntre, semanasParaElegir,
} from './fechas.js';

describe('semana en captura', () => {
  const cerradas = (...semanas) => semanas.map((semana) => ({ anio_iso: 2026, semana }));
  const sabado = '2026-12-19'; // semana 51

  it('es la pasada mientras siga abierta', () => {
    expect(semanaCaptura(cerradas(49), sabado)).toEqual({ anio: 2026, semana: 50 });
  });
  it('cerrada la pasada, sigue con la semana en curso', () => {
    expect(semanaCaptura(cerradas(49, 50), sabado)).toEqual({ anio: 2026, semana: 51 });
  });
  it('cerrada también la en curso (viernes o sábado), pasa a la próxima', () => {
    expect(semanaCaptura(cerradas(50, 51), sabado)).toEqual({ anio: 2026, semana: 52 });
  });
  it('cruza el año', () => {
    expect(semanaCaptura(cerradas(52, 53), '2027-01-02')).toEqual({ anio: 2027, semana: 1 });
  });
  it('la semana que se paga sigue siendo la pasada', () => {
    expect(semanaPago(sabado)).toEqual({ anio: 2026, semana: 50 });
  });
});

describe('semana de pago de un registro', () => {
  const cerradas = (...semanas) => semanas.map((semana) => ({ anio_iso: 2026, semana }));
  it('la de su fecha si está abierta', () => {
    expect(semanaDePago('2026-12-19', cerradas(50))).toEqual({ anio: 2026, semana: 51 });
  });
  it('cerrada su semana (cierre en viernes), va al siguiente pago', () => {
    expect(semanaDePago('2026-12-19', cerradas(50, 51))).toEqual({ anio: 2026, semana: 52 });
    expect(semanaDePago('2026-12-09', cerradas(49, 50, 51))).toEqual({ anio: 2026, semana: 52 });
  });
});

describe('semana ISO (igual que ISOWEEKNUM de Excel)', () => {
  it.each([
    ['2026-10-10', 2026, 41],
    ['2026-10-05', 2026, 41],
    ['2026-10-11', 2026, 41],
    ['2026-09-14', 2026, 38],
    ['2026-12-31', 2026, 53],
    ['2027-01-01', 2026, 53],
    ['2027-01-04', 2027, 1],
  ])('%s → %i-S%i', (fecha, anio, semana) => {
    expect(semanaISO(fecha)).toEqual({ anio, semana });
  });

  it('lunes y días de la semana', () => {
    expect(lunesDeSemana(2026, 41)).toBe('2026-10-05');
    expect(lunesDeSemana(2027, 1)).toBe('2027-01-04');
    expect(diasDeSemana(2026, 41)).toEqual(['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11']);
  });

  it('se desplaza entre años', () => {
    expect(desplazarSemana({ anio: 2026, semana: 53 }, 1)).toEqual({ anio: 2027, semana: 1 });
    expect(desplazarSemana({ anio: 2026, semana: 41 }, -3)).toEqual({ anio: 2026, semana: 38 });
    expect(semanasEntre({ anio: 2026, semana: 38 }, { anio: 2026, semana: 41 })).toHaveLength(4);
  });

  it('rango de la semana como en la demo', () => {
    expect(rangoSemanaTexto(2026, 41)).toBe('5 oct – 11 oct 2026');
  });
});

describe('rangos de semanas completas (lunes a domingo)', () => {
  it('un rango de semanas va del lunes de la primera al domingo de la última', () => {
    expect(fechasDeSemanas({ anio: 2026, semana: 38 }, { anio: 2026, semana: 41 })).toEqual({ desde: '2026-09-14', hasta: '2026-10-11' });
  });

  it('un mes son las semanas con su jueves en ese mes: ninguna se parte', () => {
    // Septiembre 2026: del lun 31 ago al dom 27 sep (la semana 40 tiene su jueves el 1 oct).
    expect(semanasDelMes('2026-09-15')).toEqual({ desde: { anio: 2026, semana: 36 }, hasta: { anio: 2026, semana: 39 } });
    expect(semanasDelMes('2026-10-10')).toEqual({ desde: { anio: 2026, semana: 40 }, hasta: { anio: 2026, semana: 44 } });
    // Enero 2027 empieza en viernes: su primera semana es la 1 de 2027, no la 53 de 2026.
    expect(semanasDelMes('2027-01-20')).toEqual({ desde: { anio: 2027, semana: 1 }, hasta: { anio: 2027, semana: 4 } });
  });

  it('mes de una semana', () => {
    expect(mesDeSemana({ anio: 2026, semana: 40 })).toBe('2026-10');
    expect(mesDeSemana({ anio: 2026, semana: 39 })).toBe('2026-09');
  });

  it('opciones de semana sin huecos desde la más antigua con datos', () => {
    const actual = { anio: 2026, semana: 41 };
    expect(semanasParaElegir([{ anio: 2026, semana: 38 }, { anio: 2026, semana: 40 }], actual).map((s) => s.semana)).toEqual([38, 39, 40, 41]);
    expect(semanasParaElegir([], actual)).toEqual([actual]);
    expect(etiquetaSemana({ anio: 2025, semana: 52 }, actual)).toBe('Semana 52 · 2025');
  });
});

describe('hoyMerida', () => {
  it('usa la hora de Mérida (UTC−6), no la del equipo', () => {
    expect(hoyMerida(new Date('2026-10-11T05:30:00Z'))).toBe('2026-10-10');
    expect(hoyMerida(new Date('2026-10-11T06:30:00Z'))).toBe('2026-10-11');
  });
});

describe('días', () => {
  it('domingo e índice (0 = lunes)', () => {
    expect(esDomingo('2026-10-11')).toBe(true);
    expect(esDomingo('2026-10-10')).toBe(false);
    expect(indiceDia('2026-10-05')).toBe(0);
    expect(indiceDia('2026-10-11')).toBe(6);
  });

  it('meses', () => {
    expect(mesAnterior('2026-10-10')).toBe('2026-09-01');
    expect(nombreMes('2026-09-01')).toBe('Septiembre');
  });
});
