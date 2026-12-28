import { describe, expect, it } from 'vitest';
import { Buffer } from 'node:buffer';
import { inflateSync } from 'node:zlib';
import { LINEAS_MEDIA_HOJA, acomodoRecibos, agruparRecibos, generarRecibos, nombreArchivoRecibos } from './recibo.js';

const base = { empleado_id: 19, nombre: 'Delmer Adolfo Gamboa Arjona', anio_iso: 2026, semana: 41, desayuno: false, almuerzo: false, cena: false, importe_desayuno: 0, importe_almuerzo: 0, importe_cena: 0 };
const he = (id, fecha, horas, tarifa, extra = {}) => ({
  ...base, id, fecha, tipo_etiqueta: 'Normal local', horas, tarifa_aplicada: tarifa, importe_he: horas * tarifa, ...extra,
});
const registros = [
  he(3, '2026-10-07', 0.5, 60),
  he(1, '2026-10-05', 2, 60, { desayuno: true, importe_desayuno: 60 }),
  he(2, '2026-10-06', 1, 60, { cena: true, importe_cena: 70, almuerzo: true, importe_almuerzo: 50 }),
];
const otro = { ...he(9, '2026-10-05', 1, 60), empleado_id: 1, nombre: 'Adolfo Sulub Garcia' };

describe('agruparRecibos', () => {
  it('un recibo por empleado y cuenta: horas extra; desayuno y cena; almuerzo', () => {
    const recibos = agruparRecibos(registros);
    expect(recibos.map((r) => [r.cuenta, r.lineas.length, r.total])).toEqual([['HE', 3, 210], ['DC', 2, 130], ['AL', 1, 50]]);
  });

  it('las líneas van por fecha y llevan su importe', () => {
    const [horas, comidas] = agruparRecibos(registros);
    expect(horas.lineas.map((l) => [l.fecha, l.importe])).toEqual([['2026-10-05', 120], ['2026-10-06', 60], ['2026-10-07', 30]]);
    expect(horas.lineas[0].concepto).toBe('Normal local · 2 h × $60.00');
    expect(comidas.lineas.map((l) => `${l.fecha} ${l.concepto}`)).toEqual(['2026-10-05 Desayuno', '2026-10-06 Cena']);
  });

  it('un registro atrasado (de una semana ya cerrada) lo dice en su línea', () => {
    const atrasado = he(8, '2026-09-27', 1, 80, { cena: true, importe_cena: 70 });
    const [horas, comidas] = agruparRecibos([atrasado]);
    expect([horas.semana, horas.lineas[0].concepto]).toEqual([41, 'Normal local · 1 h × $80.00 (atrasado, sem. 39)']);
    expect(comidas.lineas[0].concepto).toBe('Cena (atrasado, sem. 39)');
  });

  it('varios empleados: ordenados por nombre', () => {
    const recibos = agruparRecibos([...registros, otro]);
    expect(recibos.map((r) => `${r.nombre.split(' ')[0]}-${r.cuenta}`)).toEqual(['Adolfo-HE', 'Delmer-HE', 'Delmer-DC', 'Delmer-AL']);
  });

  it('desayuno y cena del mismo día van en una sola línea', () => {
    const ambos = he(7, '2026-10-08', 1, 60, { desayuno: true, importe_desayuno: 60, cena: true, importe_cena: 70 });
    const dc = agruparRecibos([...registros, ambos]).find((r) => r.cuenta === 'DC');
    expect(dc.lineas.map((l) => [l.fecha, l.concepto, l.importe])).toEqual([
      ['2026-10-05', 'Desayuno', 60], ['2026-10-06', 'Cena', 70], ['2026-10-08', 'Desayuno $60.00 + Cena $70.00', 130],
    ]);
    expect(dc.total).toBe(260);
  });

  it('un registro de sólo alimentos no genera recibo de horas extra', () => {
    const soloComida = { ...base, id: 5, fecha: '2026-10-05', tipo_etiqueta: 'Solo alimentos', horas: 0, importe_he: 0, cena: true, importe_cena: 70 };
    expect(agruparRecibos([soloComida]).map((r) => r.cuenta)).toEqual(['DC']);
  });
});

describe('archivo de recibos', () => {
  it('nombre del archivo', () => {
    expect(nombreArchivoRecibos([registros[0]])).toBe('Recibo_Delmer_Adolfo_Gamboa_Arjona_S41_HE.pdf');
    expect(nombreArchivoRecibos(registros)).toBe('Recibos_Semana41_3.pdf');
  });

  it('media hoja: orden para cortar el montón y apilar (los de cada empleado quedan juntos)', () => {
    const r = (n) => ({ n, lineas: [] });
    const { media, paginas } = acomodoRecibos([0, 1, 2, 3, 4].map(r));
    expect(media).toBe(true);
    // Hoja 1: recibos 1 y 4; hoja 2: 2 y 5; hoja 3: 3. Cortadas juntas y la pila de abajo debajo: 1, 2, 3, 4, 5.
    expect(paginas.map((p) => p.map((x) => x.n))).toEqual([[0, 3], [1, 4], [2]]);
  });

  it('si uno no cabe en media hoja, todos van en hoja completa (nunca mezclados)', () => {
    const r = (lineas) => ({ lineas: Array.from({ length: lineas }) });
    expect(acomodoRecibos([r(3), r(LINEAS_MEDIA_HOJA)]).media).toBe(true);
    const { media, paginas } = acomodoRecibos([r(3), r(LINEAS_MEDIA_HOJA + 1), r(2)]);
    expect(media).toBe(false);
    expect(paginas.map((p) => p.length)).toEqual([1, 1, 1]);
  });

  it('PDF para impresora: hojas carta, contenido comprimido y coordenadas con 2 decimales', async () => {
    const blob = await generarRecibos([...registros, otro], { fechaPago: '2026-10-16' });
    const bytes = Buffer.from(await blob.arrayBuffer());
    const texto = bytes.toString('latin1');
    expect(texto.startsWith('%PDF')).toBe(true);
    const paginas = texto.split('/Type /Page').length - 1 - (texto.split('/Type /Pages').length - 1);
    expect(paginas).toBe(2); // 4 recibos en media hoja
    expect(new Set(texto.match(/\/MediaBox \[[^\]]*\]/g))).toEqual(new Set(['/MediaBox [0 0 612. 792.]']));
    // Cada página: un stream comprimido; al descomprimirlo, ninguna coordenada con más de 2 decimales
    // (los colores van de 0 a 1 con 3 decimales: eso es normal).
    const inicio = texto.indexOf('stream', texto.indexOf('/FlateDecode')) + 'stream'.length;
    const fin = texto.indexOf('endstream', inicio);
    const contenido = inflateSync(bytes.subarray(texto[inicio] === '\r' ? inicio + 2 : inicio + 1, fin)).toString('latin1');
    expect(contenido).toContain('RECIBO DE PAGO');
    expect(contenido.match(/(?<![\d.])[1-9]\d*\.\d{3,}/)).toBeNull();
  }, 30_000);
});
