import { useSemanasCerradas } from '../datos/consultas.js';
import { semanaCaptura } from '../logica/fechas.js';
import Cargando from './Cargando.jsx';

/**
 * Espera las semanas cerradas y entrega la semana en captura (la pasada, o la en curso si la pasada ya se
 * cerró). `children` es una función: (actual) => vista.
 */
export default function ConSemanaCaptura({ children }) {
  const cerradasQ = useSemanasCerradas();
  if (cerradasQ.isPending || cerradasQ.error) return <Cargando error={cerradasQ.error} />;
  return children(semanaCaptura(cerradasQ.data));
}
