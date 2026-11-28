/* =========================================================
   carga-3d.js — Carga diferida de los visores 3D del index
   Three.js (importmap) y los modelos .glb solo se descargan
   cuando el usuario se acerca a "Personajes 3D" o "Escenario 3D".
   Así la carga inicial queda ligera y Lighthouse móvil sube.
========================================================= */
const MODULOS = {
  personajes: () => import('./personajes3d.js'),
  escenario: () => import('./escena3d.js')
};

const observador = new IntersectionObserver(entradas => {
  entradas.forEach(entrada => {
    if (!entrada.isIntersecting) return;
    observador.unobserve(entrada.target);
    MODULOS[entrada.target.id]().catch(err =>
      console.error('[3D] No se pudo cargar el visor de', entrada.target.id, err));
  });
}, { rootMargin: '600px 0px' });

Object.keys(MODULOS).forEach(id => {
  const seccion = document.getElementById(id);
  if (seccion) observador.observe(seccion);
});
