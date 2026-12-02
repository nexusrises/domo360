import React from 'react';

/**
 * Renderiza el título de una propiedad aplicando el degradado animado
 * sobre la subcadena indicada en `propiedad.tituloDestacado`.
 */
export function renderTituloPropiedad(propiedad) {
  if (!propiedad?.titulo) return null;
  const { titulo, tituloDestacado } = propiedad;
  if (!tituloDestacado || !titulo.includes(tituloDestacado)) {
    return titulo;
  }

  const idx = titulo.indexOf(tituloDestacado);
  const antes = titulo.slice(0, idx);
  const despues = titulo.slice(idx + tituloDestacado.length);

  return (
    <>
      {antes}
      <span className="text-gradient-rise drop-shadow-[0_2px_8px_rgba(0,242,254,0.25)]">
        {tituloDestacado}
      </span>
      {despues}
    </>
  );
}
