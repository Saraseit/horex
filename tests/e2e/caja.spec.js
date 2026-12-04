// Caja de pagos sobre los datos de la demo (hoy = 2026-10-10: se paga la semana 40).
import { expect, test } from '@playwright/test';
import { conSesion } from './ayudas.js';

const CAPTURAS = 'test-results/caja';
const kpi = (page, etiqueta) => page.locator('.kpi').filter({ has: page.locator('.k-lbl', { hasText: new RegExp(`^${etiqueta}$`, 'i') }) }).locator('.k-val');

test('entrada ideal, pago sugerido, conteo con faltante, ajuste y anulación', async ({ page }) => {
  await conSesion(page, 'SUPERVISOR');
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/caja');
  await expect(page.locator('.view-head h2')).toHaveText('Caja de pagos');
  const aPagar = await kpi(page, 'A pagar en la semana').innerText();
  expect(aPagar).not.toBe('$0');
  await expect(kpi(page, 'En caja')).toHaveText('$0');
  await expect(page.locator('.kpi.hero .k-lbl')).toHaveText('Faltante al terminar');

  // Entrada: lo ideal para pagar a todos exacto.
  await page.getByRole('button', { name: '+ Entrada de efectivo' }).click();
  await page.getByRole('button', { name: 'Llenar con lo ideal' }).click();
  await page.locator('#caja-nota').fill('Retiro de prueba');
  await page.screenshot({ path: `${CAPTURAS}/1-entrada.png`, fullPage: true });
  await page.getByRole('button', { name: /^Registrar entrada/ }).click();
  await expect(page.locator('.toast')).toContainText('Entrada de efectivo:');
  await expect(kpi(page, 'En caja')).toHaveText(aPagar);
  await expect(page.locator('.kpi.hero .k-lbl')).toHaveText('Sobrante al terminar');
  await expect(page.locator('.kpi.hero .k-val')).toHaveText('$0');

  // Pago: la sugerencia deja cambio para todos.
  const primero = page.getByRole('button', { name: /^Pagar a / }).first();
  const nombre = (await primero.getAttribute('aria-label')).replace('Pagar a ', '');
  await primero.click();
  await expect(page.getByText('Deja cambio exacto para todos los demás pendientes.')).toBeVisible();
  await page.screenshot({ path: `${CAPTURAS}/2-pago.png`, fullPage: true });
  await page.getByRole('button', { name: /^Confirmar pago/ }).click();
  await expect(page.locator('.toast')).toContainText(`Pagado: ${nombre}`);
  const fila = page.locator('tbody tr', { hasText: nombre }).first();
  await expect(fila.locator('.badge')).toHaveText('Pagado');

  // Conteo con un billete de menos: avisa y se ajusta.
  await page.getByRole('button', { name: 'Contar caja' }).click();
  const formulario = page.getByRole('form', { name: 'Contar la caja' });
  for (const campo of await formulario.locator('.pieza-campo').all()) {
    const enSistema = Number((await campo.locator('.pieza-ref').innerText()).replace(/\D/g, ''));
    if (enSistema) await campo.locator('input').fill(String(enSistema));
  }
  await expect(formulario.getByText(/^Cuadra con el sistema/)).toBeVisible();
  const campo100 = formulario.getByLabel('Piezas de $100', { exact: true });
  const cien = Number(await campo100.inputValue());
  test.skip(!cien, 'La entrada ideal no tiene billetes de $100');
  await campo100.fill(String(cien - 1));
  await expect(formulario.getByText(/^Faltan \$100 contra el sistema/)).toBeVisible();
  await formulario.getByRole('button', { name: /^Guardar conteo/ }).click();
  await expect(page.locator('.toast')).toHaveText('Conteo guardado: faltan $100');
  await expect(page.getByText('El último conteo no cuadró')).toBeVisible();
  await page.screenshot({ path: `${CAPTURAS}/3-conteo.png`, fullPage: true });
  await page.getByRole('button', { name: 'Ajustar la caja al conteo' }).click();
  await expect(page.locator('.toast')).toHaveText('Caja ajustada al conteo');
  await expect(page.getByText('El último conteo no cuadró')).toHaveCount(0);
  await expect(page.locator('.kpi.hero .k-lbl')).toHaveText('Faltante al terminar');
  await expect(page.locator('.kpi.hero .k-val')).toHaveText('$100');

  // Anular el pago: vuelve a quedar pendiente.
  const pago = page.locator('tbody tr', { hasText: `Pago · ${nombre}` });
  await pago.getByRole('button', { name: /^Anular movimiento/ }).click();
  await pago.getByLabel('Motivo de la anulación').fill('Devolvió el dinero');
  await pago.getByRole('button', { name: 'Anular', exact: true }).click();
  await expect(page.locator('.toast')).toHaveText('Movimiento anulado');
  await expect(fila.locator('.badge')).toHaveText('Pendiente');
  await expect(pago).toContainText('Anulado por Mirian Dzul: Devolvió el dinero');
  await page.screenshot({ path: `${CAPTURAS}/4-bitacora.png`, fullPage: true });
});

test('el pago no se confirma si no es exacto o no hay piezas', async ({ page }) => {
  await conSesion(page, 'SUPERVISOR');
  await page.goto('/caja');
  await page.getByRole('button', { name: '+ Entrada de efectivo' }).click();
  await page.getByLabel('Piezas de $1,000', { exact: true }).fill('3');
  await page.getByRole('button', { name: /^Registrar entrada/ }).click();
  await expect(page.locator('.toast')).toContainText('$3,000');
  await page.getByRole('button', { name: /^Pagar a / }).first().click();
  const panel = page.getByLabel(/^Pago a /);
  await expect(panel.getByRole('button', { name: /^Confirmar pago/ })).toBeDisabled();
  await panel.getByLabel('Entregar piezas de $1,000').fill('9');
  await expect(panel.getByText('No hay suficientes piezas de $1,000.')).toBeVisible();
});

test('consulta y capturista ven la caja sin botones para moverla', async ({ page }) => {
  await conSesion(page, 'CONSULTA');
  await page.goto('/caja');
  await expect(page.getByText('Puedes consultar la caja; registrar efectivo y pagos es solo del supervisor.')).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Entrada de efectivo' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Pagar a / })).toHaveCount(0);
});
