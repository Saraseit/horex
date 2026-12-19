import { useNavigate } from 'react-router-dom';
import { useSemanasCerradas } from '../datos/consultas.js';
import { semanaCaptura } from '../logica/fechas.js';

export default function Topbar({ titulo }) {
  const navegar = useNavigate();
  // Semana en captura: la pasada mientras siga abierta; cerrada ésa, la semana en curso.
  const cerradasQ = useSemanasCerradas();
  const captura = cerradasQ.data ? semanaCaptura(cerradasQ.data) : null;
  return (
    <header className="topbar">
      <div className="topbar-title">{titulo}</div>
      <div className="topbar-right">
        {/* Un solo nodo de texto: partido en varios, el kerning cambia un píxel respecto a la demo. */}
        {captura && <span className="semana-tag" title="Semana en captura: la pasada mientras siga abierta; al cerrarla, la semana en curso">{`Semana ${captura.semana} · ${captura.anio}`}</span>}
        <button type="button" className="btn btn-ghost btn-xs" onClick={() => navegar('/semana')}>Ver semana</button>
      </div>
    </header>
  );
}
