// Tema de la interfaz: "sistema" sigue al dispositivo (prefers-color-scheme); "claro" y "oscuro" lo fijan.
// Se guarda por navegador. index.html aplica lo guardado antes de pintar para que no parpadee.
export const CLAVE_TEMA = 'horex-tema';

export const TEMAS = [
  { valor: 'sistema', texto: 'Auto', titulo: 'Usar el tema del dispositivo' },
  { valor: 'claro', texto: 'Claro', titulo: 'Tema claro' },
  { valor: 'oscuro', texto: 'Oscuro', titulo: 'Tema oscuro' },
];

const ATRIBUTO = { claro: 'light', oscuro: 'dark' };

export function leerTema() {
  try {
    const guardado = localStorage.getItem(CLAVE_TEMA);
    return Object.hasOwn(ATRIBUTO, guardado ?? '') ? guardado : 'sistema';
  } catch {
    return 'sistema';
  }
}

export function aplicarTema(tema) {
  const raiz = document.documentElement;
  if (Object.hasOwn(ATRIBUTO, tema)) raiz.dataset.theme = ATRIBUTO[tema];
  else delete raiz.dataset.theme;
}

export function guardarTema(tema) {
  try {
    if (Object.hasOwn(ATRIBUTO, tema)) localStorage.setItem(CLAVE_TEMA, tema);
    else localStorage.removeItem(CLAVE_TEMA);
  } catch {
    // Sin almacenamiento (modo privado estricto): el tema dura sólo esta visita.
  }
  aplicarTema(tema);
}
