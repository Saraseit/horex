// Selector de tema del menú lateral: fija claro u oscuro, lo recuerda al recargar y "Auto" sigue al sistema.
import { expect, test } from '@playwright/test';
import { conSesion } from './ayudas.js';

const fondo = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const atributo = (page) => page.evaluate(() => document.documentElement.dataset.theme ?? null);

for (const ancho of [1366, 400]) {
  test(`tema claro, oscuro y automático (${ancho}px)`, async ({ page }) => {
    await conSesion(page, 'CAPTURISTA');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: ancho, height: 768 });
    await page.goto('/semana');
    const selector = page.getByRole('group', { name: 'Tema' });
    await expect(selector.getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'true');
    const claro = await fondo(page);

    await selector.getByRole('button', { name: 'Oscuro' }).click();
    expect(await atributo(page)).toBe('dark');
    const oscuro = await fondo(page);
    expect(oscuro).not.toBe(claro);
    await page.screenshot({ path: `test-results/tema/oscuro-${ancho}.png` });

    // Se recuerda al recargar, desde el primer pintado.
    await page.reload();
    expect(await atributo(page)).toBe('dark');
    await expect(page.getByRole('group', { name: 'Tema' }).getByRole('button', { name: 'Oscuro' })).toHaveAttribute('aria-pressed', 'true');
    expect(await fondo(page)).toBe(oscuro);

    // "Claro" gana aunque el dispositivo esté en oscuro.
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.getByRole('group', { name: 'Tema' }).getByRole('button', { name: 'Claro' }).click();
    expect(await atributo(page)).toBe('light');
    expect(await fondo(page)).toBe(claro);

    // "Auto" vuelve a seguir al dispositivo.
    await page.getByRole('group', { name: 'Tema' }).getByRole('button', { name: 'Auto' }).click();
    expect(await atributo(page)).toBeNull();
    expect(await fondo(page)).toBe(oscuro);
    expect(await page.evaluate(() => localStorage.getItem('horex-tema'))).toBeNull();
  });
}
