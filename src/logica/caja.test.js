import { describe, expect, it } from 'vitest';
import {
  combinar, composiciones, cuentasPorPersona, faltaPedir, limpiar, montoDe, necesidadIdeal, planificar,
  primeraComposicion, resumenCaja, saldo, sugerirPago, textoPiezas,
} from './caja.js';

describe('piezas', () => {
  it('monto, limpieza y texto', () => {
    expect(montoDe({ 1000: 2, 20: 3, 5: 1 })).toBe(2065);
    expect(limpiar({ 1000: 0, 500: 2, 3: 9, 20: '1' })).toEqual({ 500: 2, 20: 1 });
    expect(combinar({ 1000: 2, 50: 1 }, { 1000: 1, 50: 1 }, -1)).toEqual({ 1000: 1 });
    expect(textoPiezas({ 20: 1, 1000: 3 })).toBe('3 × $1,000 · 1 × $20');
    expect(textoPiezas({})).toBe('Sin piezas');
  });

  it('saldo: entradas y ajustes suman; pagos y salidas restan; anulados y conteos no cuentan', () => {
    const movs = [
      { tipo: 'ENTRADA', piezas: { 1000: 5, 100: 10 } },
      { tipo: 'PAGO', piezas: { 1000: 1, 100: 2 } },
      { tipo: 'PAGO', piezas: { 1000: 1 }, anulado_at: '2026-12-04' },
      { tipo: 'SALIDA', piezas: { 100: 1 } },
      { tipo: 'AJUSTE', piezas: { 100: -1 } },
      { tipo: 'ARQUEO', piezas: { 1000: 99 } },
    ];
    expect(saldo(movs)).toEqual({ 1000: 4, 100: 6 });
  });
});

describe('composiciones', () => {
  it('primero los billetes grandes', () => {
    expect(primeraComposicion(1385, { 1000: 5, 500: 5, 200: 5, 100: 5, 50: 5, 20: 5, 10: 5, 5: 5 }))
      .toEqual({ 1000: 1, 200: 1, 100: 1, 50: 1, 20: 1, 10: 1, 5: 1 });
  });

  it('si el grande no cuadra, busca otra forma (60 = 3 × 20 aunque haya un 50)', () => {
    expect(primeraComposicion(60, { 50: 1, 20: 3 })).toEqual({ 20: 3 });
  });

  it('sin forma exacta, null; tampoco con centavos', () => {
    expect(primeraComposicion(15, { 10: 3 })).toBeNull();
    expect(primeraComposicion(60.5, { 50: 2, 10: 2 })).toBeNull();
  });

  it('todas las formas, de más grandes a más chicas', () => {
    const todas = [...composiciones(100, { 100: 1, 50: 2, 20: 5 })];
    expect(todas).toEqual([{ 100: 1 }, { 50: 2 }, { 20: 5 }]);
  });
});

describe('planificar y sugerir', () => {
  it('reparte para que a todos les alcance el cambio', () => {
    const plan = planificar([{ id: 1, monto: 1500 }, { id: 2, monto: 70 }, { id: 3, monto: 30 }], { 1000: 1, 500: 1, 50: 1, 20: 2, 10: 1 });
    expect(plan.sinCambio).toEqual([]);
    expect(plan.restante).toEqual({});
  });

  it('el pago sugerido deja cambio exacto para el siguiente', () => {
    const inventario = { 100: 1, 50: 1, 20: 2, 10: 1 };
    const s = sugerirPago(100, inventario, [{ id: 'b', monto: 100 }]);
    expect(s.seguro).toBe(true);
    expect(montoDe(s.piezas)).toBe(100);
    expect(planificar([{ id: 'b', monto: 100 }], combinar(inventario, s.piezas, -1)).sinCambio).toEqual([]);
  });

  it('guarda el billete que otro necesita', () => {
    // Pagos de 100 y 50 con 50 · 50 · 20 × 5. Si al de 100 se le dan los dos de 50, al otro no se le puede pagar exacto.
    const s = sugerirPago(100, { 50: 2, 20: 5 }, [{ id: 'x', monto: 50 }]);
    expect(s).toEqual({ seguro: true, piezas: { 20: 5 }, sinCambio: [] });
    // Lo mismo si se agotan los intentos: lo resuelve el reparto de todos juntos.
    expect(sugerirPago(100, { 50: 2, 20: 5 }, [{ id: 'x', monto: 50 }], { intentos: 1 }))
      .toEqual({ seguro: true, piezas: { 20: 5 }, sinCambio: [] });
  });

  it('cuando no alcanza para todos, avisa a quién le faltaría', () => {
    const s = sugerirPago(50, { 50: 1 }, [{ id: 'x', monto: 50 }]);
    expect(s).toMatchObject({ seguro: false, piezas: { 50: 1 }, sinCambio: [{ id: 'x', monto: 50 }] });
    expect(sugerirPago(50, { 20: 1 }, [])).toBeNull();
  });

  it('prefiere billetes grandes cuando no le quita cambio a nadie', () => {
    const s = sugerirPago(600, { 500: 1, 200: 2, 100: 1 }, [{ id: 'y', monto: 400 }]);
    expect(s).toMatchObject({ seguro: true, piezas: { 500: 1, 100: 1 } });
  });

  it('necesidad ideal y lo que falta pedir', () => {
    expect(necesidadIdeal([1385, 60])).toEqual({ 1000: 1, 200: 1, 100: 1, 50: 2, 20: 1, 10: 2, 5: 1 });
    expect(faltaPedir([1385], { 1000: 3, 200: 1, 100: 1, 50: 1, 20: 1 })).toEqual({ 10: 1, 5: 1 });
  });
});

describe('cuentas por persona y resumen', () => {
  const registros = [
    { empleado_id: 1, nombre: 'Ana', importe_he: 300, importe_desayuno: 60, importe_cena: 0, importe_almuerzo: 60, total: 420 },
    { empleado_id: 1, nombre: 'Ana', importe_he: 0, importe_desayuno: 0, importe_cena: 60, importe_almuerzo: 0, total: 60 },
    { empleado_id: 2, nombre: 'Beto', importe_he: 150, importe_desayuno: 0, importe_cena: 0, importe_almuerzo: 0, total: 150 },
  ];

  it('suma las tres cuentas por persona y resta lo pagado', () => {
    const movs = [{ tipo: 'PAGO', empleado_id: 2, empleado_nombre: 'Beto', monto: 200, piezas: { 200: 1 } }];
    const [ana, beto] = cuentasPorPersona(registros, movs);
    expect(ana).toMatchObject({ he: 300, dc: 120, al: 60, total: 480, pagado: 0, porPagar: 480 });
    expect(beto).toMatchObject({ total: 150, pagado: 200, porPagar: -50 });
  });

  it('resumen: lo que hay, lo que falta y lo que sobra al terminar', () => {
    const movs = [
      { tipo: 'ENTRADA', piezas: { 500: 1, 200: 1, 100: 1, 50: 1 }, monto: 850 },
      { tipo: 'PAGO', empleado_id: 2, empleado_nombre: 'Beto', piezas: { 100: 1, 50: 1 }, monto: 150 },
    ];
    const r = resumenCaja(registros, movs);
    expect(r).toMatchObject({
      total: 630, pagado: 150, porPagar: 480, efectivo: 700, alTerminar: 220, pagadas: 1, pendientes: 1, entradas: 850,
    });
    // 480 = 200 + 200 + 50 + 20 + 10, pero sólo hay 500 y 200: no se puede pagar exacto.
    expect(r.sinCambio).toEqual([{ id: 1, monto: 480 }]);
    expect(r.faltaPedir).toEqual({ 200: 1, 50: 1, 20: 1, 10: 1 });
  });
});
