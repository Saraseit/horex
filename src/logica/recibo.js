// Recibos para que el empleado firme (pedido del usuario, 13 oct 2026):
// · Uno por empleado, semana y cuenta, con todos sus registros como líneas (fecha, concepto, importe).
// · Tres cuentas que se pagan por separado: horas extra; desayuno y cena; almuerzo. Quien cobra las tres
//   firma tres recibos.
// · Impresión (pedido del usuario, 9 nov 2026): todos los recibos del PDF van en media hoja carta si todos
//   caben (hasta 12 líneas); si alguno no cabe, todos van en hoja completa. Nunca mezclados.
// · En media hoja el orden es para "cortar y apilar": se imprime a una cara, se corta el montón completo por la
//   mitad y la pila de abajo va debajo de la de arriba; así quedan en orden y los de cada empleado, juntos.
// · El desayuno y la cena de un mismo día van en una sola línea.
// agruparRecibos y acomodoRecibos son puras (con pruebas); generarRecibos arma el PDF con jsPDF.
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { parseD, rangoSemanaTexto, semanaISO } from './fechas.js';

export const CUENTAS = [
  { clave: 'HE', titulo: 'Horas extra' },
  { clave: 'DC', titulo: 'Desayuno y cena' },
  { clave: 'AL', titulo: 'Almuerzo' },
];
const ORDEN_CUENTA = Object.fromEntries(CUENTAS.map((c, i) => [c.clave, i]));
export const LINEAS_MEDIA_HOJA = 12;

const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 });
const fechaLinea = (fecha) => format(parseD(fecha), 'EEE dd MMM', { locale: es });

/** Líneas que cada registro aporta a cada cuenta. */
function lineasDe(r) {
  const lineas = [];
  // Registro atrasado (su semana ya estaba cerrada): se paga en esta semana; la línea lo dice.
  const propia = semanaISO(r.fecha);
  const nota = r.semana && (propia.anio !== r.anio_iso || propia.semana !== r.semana) ? ` (atrasado, sem. ${propia.semana})` : '';
  if (Number(r.horas) > 0) {
    lineas.push({
      cuenta: 'HE',
      fecha: r.fecha,
      concepto: `${r.tipo_etiqueta} · ${Number(r.horas).toLocaleString('es-MX')} h × ${pesos.format(r.tarifa_aplicada)}${nota}`,
      importe: Number(r.importe_he),
    });
  }
  if (r.desayuno) lineas.push({ cuenta: 'DC', fecha: r.fecha, concepto: `Desayuno${nota}`, importe: Number(r.importe_desayuno) });
  if (r.cena) lineas.push({ cuenta: 'DC', fecha: r.fecha, concepto: `Cena${nota}`, importe: Number(r.importe_cena) });
  if (r.almuerzo) lineas.push({ cuenta: 'AL', fecha: r.fecha, concepto: `Almuerzo${nota}`, importe: Number(r.importe_almuerzo) });
  return lineas.map((l) => ({ ...l, registro: r.id }));
}

/**
 * Agrupa registros en recibos: [{ clave, cuenta, titulo, empleadoId, nombre, anio, semana, lineas, total }].
 * Orden: empleado, semana y cuenta (horas extra, desayuno y cena, almuerzo).
 */
export function agruparRecibos(registros) {
  const recibos = new Map();
  for (const r of registros) {
    for (const l of lineasDe(r)) {
      const clave = `${r.empleado_id}|${r.anio_iso}|${r.semana}|${l.cuenta}`;
      if (!recibos.has(clave)) {
        recibos.set(clave, {
          clave,
          cuenta: l.cuenta,
          titulo: CUENTAS[ORDEN_CUENTA[l.cuenta]].titulo,
          empleadoId: r.empleado_id,
          nombre: r.nombre,
          anio: r.anio_iso,
          semana: r.semana,
          lineas: [],
          total: 0,
        });
      }
      const recibo = recibos.get(clave);
      recibo.lineas.push(l);
      recibo.total += l.importe;
    }
  }
  const lista = [...recibos.values()];
  for (const r of lista) {
    r.lineas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.registro - b.registro);
    if (r.cuenta === 'DC') r.lineas = unirPorDia(r.lineas);
  }
  return lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.anio - b.anio || a.semana - b.semana
    || ORDEN_CUENTA[a.cuenta] - ORDEN_CUENTA[b.cuenta]);
}

/** Desayuno y cena del mismo día en una línea: "Desayuno $60.00 + Cena $70.00", con la suma como importe. */
function unirPorDia(lineas) {
  const porDia = [];
  for (const l of lineas) {
    const ultimo = porDia.at(-1);
    if (ultimo?.fecha === l.fecha) ultimo.partes.push(l);
    else porDia.push({ fecha: l.fecha, partes: [l] });
  }
  return porDia.map(({ fecha, partes }) => ({
    cuenta: 'DC',
    fecha,
    concepto: partes.length === 1 ? partes[0].concepto : partes.map((x) => `${x.concepto} ${pesos.format(x.importe)}`).join(' + '),
    importe: partes.reduce((t, x) => t + x.importe, 0),
    registro: partes[0].registro,
  }));
}

/**
 * Páginas del PDF: [[recibo] | [arriba, abajo]]. Media hoja si todos caben; si no, hoja completa para todos.
 * En media hoja, la hoja i lleva el recibo i arriba y el i + (número de hojas) abajo ("cortar y apilar").
 */
export function acomodoRecibos(recibos) {
  const media = recibos.every((r) => r.lineas.length <= LINEAS_MEDIA_HOJA);
  if (!media) return { media, paginas: recibos.map((r) => [r]) };
  const hojas = Math.ceil(recibos.length / 2);
  const paginas = Array.from({ length: hojas }, (_, i) => [recibos[i], recibos[hojas + i]].filter(Boolean));
  return { media, paginas };
}

const fechaTexto = (fecha) => format(parseD(fecha), "d 'de' MMMM 'de' yyyy", { locale: es });

/** PDF (Blob) con los recibos de esos registros. fechaPago: 'yyyy-MM-dd'. */
export async function generarRecibos(registros, { fechaPago }) {
  const recibos = agruparRecibos(registros);
  if (!recibos.length) throw new Error('Los registros elegidos no tienen importes que pagar.');
  const { jsPDF } = await import('jspdf');
  // Compatibilidad con impresoras: coordenadas con 2 decimales (jsPDF usa 16 por omisión, y el intérprete de
  // algunas impresoras falla con números tan largos) y contenido comprimido.
  const pdf = new jsPDF({ unit: 'mm', format: 'letter', floatPrecision: 2, compress: true });
  const ANCHO = 215.9;
  const ALTO = 279.4;
  const MITAD = ALTO / 2;
  const IZQ = 18;
  const DER = ANCHO - 18;
  const { media, paginas } = acomodoRecibos(recibos);
  const fila = media ? 4.6 : 5.5; // alto de cada línea de la tabla

  paginas.forEach((pagina, n) => {
    if (n > 0) pdf.addPage();
    if (media) {
      pdf.setDrawColor(170).setLineWidth(0.2).setLineDashPattern([2, 2], 0).line(8, MITAD, ANCHO - 8, MITAD).setLineDashPattern([], 0);
      pdf.setFont('helvetica', 'normal').setFontSize(6.5).setTextColor(150)
        .text('Cortar aquí. Corta todo el montón junto y pon la pila de abajo debajo de la de arriba.', ANCHO / 2, MITAD - 1.5, { align: 'center' });
      pdf.setTextColor(0);
    }
    pagina.forEach((rec, i) => dibujar(rec, media ? i * MITAD : 0, media ? MITAD : ALTO));
  });

  function dibujar(rec, y0, alto) {
    let y = y0 + (media ? 12 : 14);
    pdf.setTextColor(0).setFont('helvetica', 'bold').setFontSize(13).text(`RECIBO DE PAGO · ${rec.titulo.toUpperCase()}`, IZQ, y);
    pdf.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(110)
      .text(`Folio S${rec.semana}-${rec.anio}-E${rec.empleadoId}-${rec.cuenta}`, DER, y, { align: 'right' });
    pdf.setTextColor(0);

    y += media ? 8 : 9;
    const dato = (etiqueta, valor) => {
      pdf.setFont('helvetica', 'bold').setFontSize(9.5).text(etiqueta, IZQ, y);
      pdf.setFont('helvetica', 'normal').text(valor, IZQ + 36, y);
      y += media ? 5 : 5.5;
    };
    dato('Empleado:', rec.nombre);
    dato('Fecha de pago:', fechaTexto(fechaPago));
    dato('Semana de trabajo:', `Semana ${rec.semana} (${rangoSemanaTexto(rec.anio, rec.semana)})`);

    y += 1.5;
    pdf.setDrawColor(160).setLineWidth(0.3).line(IZQ, y, DER, y);
    y += 4.5;
    pdf.setFont('helvetica', 'bold').setFontSize(8.5).text('FECHA', IZQ, y).text('CONCEPTO', IZQ + 30, y).text('IMPORTE', DER, y, { align: 'right' });
    y += 2;
    pdf.line(IZQ, y, DER, y);
    pdf.setFont('helvetica', 'normal').setFontSize(9.5);
    for (const l of rec.lineas) {
      y += fila;
      pdf.text(fechaLinea(l.fecha), IZQ, y).text(l.concepto, IZQ + 30, y).text(pesos.format(l.importe), DER, y, { align: 'right' });
    }
    y += 2.5;
    pdf.line(IZQ, y, DER, y);
    y += 5.5;
    pdf.setFont('helvetica', 'bold').setFontSize(10).text('TOTAL', IZQ, y).text(pesos.format(rec.total), DER, y, { align: 'right' });
    y += 7;
    pdf.setFont('helvetica', 'normal').setFontSize(9)
      .text(`Recibí la cantidad de ${pesos.format(rec.total)} por concepto de ${rec.titulo.toLowerCase()}.`, IZQ, y);

    const yFirma = y0 + alto - 18;
    const centro = ANCHO / 2;
    pdf.setDrawColor(0).setLineWidth(0.3).line(centro - 45, yFirma, centro + 45, yFirma);
    pdf.setFontSize(9).text('Firma del empleado', centro, yFirma + 4.5, { align: 'center' });
    pdf.setFontSize(8).setTextColor(110).text(rec.nombre, centro, yFirma + 8.5, { align: 'center' });
    pdf.setTextColor(0);
  }

  return pdf.output('blob');
}

/** Recibo_Juan_Perez_S41_HE.pdf (un recibo) o Recibos_Semana41_12.pdf (varios). */
export function nombreArchivoRecibos(registros) {
  const recibos = agruparRecibos(registros);
  if (recibos.length === 1) {
    const r = recibos[0];
    const nombre = r.nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_');
    return `Recibo_${nombre}_S${r.semana}_${r.cuenta}.pdf`;
  }
  const semanas = [...new Set(recibos.map((r) => r.semana))];
  const texto = semanas.length === 1 ? semanas[0] : `${Math.min(...semanas)}-${Math.max(...semanas)}`;
  return `Recibos_Semana${texto}_${recibos.length}.pdf`;
}
