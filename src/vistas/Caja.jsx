// Caja de pagos (pedido del usuario, 4 dic 2026). Ver src/logica/caja.js y db/migraciones/0010_caja.sql.
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Alerta from '../componentes/Alerta.jsx';
import Cargando from '../componentes/Cargando.jsx';
import EncabezadoVista from '../componentes/EncabezadoVista.jsx';
import FilaKpis from '../componentes/FilaKpis.jsx';
import Insignia from '../componentes/Insignia.jsx';
import Kpi from '../componentes/Kpi.jsx';
import Tabla from '../componentes/Tabla.jsx';
import Tarjeta from '../componentes/Tarjeta.jsx';
import { useToast } from '../componentes/useToast.js';
import {
  useAnularMovimientoCaja, useCaja, useMovimientoCaja, useRegistrosSemana, useSemanasConDatos,
} from '../datos/consultas.js';
import {
  DENOMINACIONES, MOVIMIENTOS, VALORES, combinar, limpiar, montoDe, planificar, resumenCaja, sugerirPago, textoPiezas,
} from '../logica/caja.js';
import {
  claveSemana, compararSemanas, desplazarSemana, etiquetaSemana, leerClaveSemana, rangoSemanaTexto, semanaPago,
  semanasParaElegir,
} from '../logica/fechas.js';
import { fmtMoneda, normalizar, plural } from '../logica/formato.js';
import { useSesion } from '../sesion/contexto.js';

const etiquetaDen = (v) => `$${v.toLocaleString('es-MX')}`;
const cuantas = (piezas, v) => Number(piezas?.[v] ?? 0);
const hora = (iso) => format(new Date(iso), "EEE dd MMM · HH:mm", { locale: es });
const nombres = (lista, personas) => lista
  .map((p) => personas.find((x) => x.empleado_id === p.id)?.nombre ?? '—')
  .join(', ');

const FORMULARIOS = {
  ENTRADA: { titulo: 'Entrada de efectivo', boton: 'Registrar entrada', ayuda: 'Cuenta lo que te entregaron, por denominación.' },
  SALIDA: { titulo: 'Salida de efectivo', boton: 'Registrar salida', ayuda: 'Dinero que sale sin ser pago (devolución a tesorería, traspaso). La nota es obligatoria.' },
  ARQUEO: { titulo: 'Contar la caja', boton: 'Guardar conteo', ayuda: 'Cuenta lo que hay físicamente. Se compara con lo que debería haber; no mueve dinero.' },
};

export default function Caja() {
  const params = useParams();
  // Se paga la semana pasada, aunque la captura ya siga con la semana en curso.
  const actual = semanaPago();
  const seleccion = params.anio && params.semana ? { anio: Number(params.anio), semana: Number(params.semana) } : actual;
  return <ContenidoCaja key={claveSemana(seleccion)} seleccion={seleccion} actual={actual} />;
}

function ContenidoCaja({ seleccion, actual }) {
  const navegar = useNavigate();
  const toast = useToast();
  const { esSupervisor } = useSesion();
  const registrosQ = useRegistrosSemana(seleccion);
  const cajaQ = useCaja(seleccion);
  const semanasQ = useSemanasConDatos();
  const mover = useMovimientoCaja();
  const anular = useAnularMovimientoCaja();
  const [formulario, setFormulario] = useState(null); // 'ENTRADA' | 'SALIDA' | 'ARQUEO'
  const [pagando, setPagando] = useState(null); // empleado_id
  const [consulta, setConsulta] = useState('');
  const [anulando, setAnulando] = useState(null); // { id, motivo }

  const consultas = [registrosQ, cajaQ, semanasQ];
  if (consultas.some((q) => q.isPending)) return <Cargando error={consultas.find((q) => q.error)?.error} />;

  const movimientos = cajaQ.data;
  const r = resumenCaja(registrosQ.data, movimientos);
  const opciones = semanasParaElegir(semanasQ.data, actual, seleccion);
  const ir = (o) => navegar(`/caja/${o.anio}/${o.semana}`);
  const persona = r.personas.find((p) => p.empleado_id === pagando);

  function registrar(datos, mensaje, alTerminar) {
    mover.mutate({ ...seleccion, ...datos }, {
      onSuccess: () => { toast(mensaje); alTerminar?.(); },
      onError: (e) => toast(e.message),
    });
  }

  function confirmarAnulacion() {
    anular.mutate(anulando, {
      onSuccess: () => { toast('Movimiento anulado'); setAnulando(null); },
      onError: (e) => toast(e.message),
    });
  }

  // Último conteo: ¿cuadró con lo que el sistema esperaba? ¿ya se ajustó?
  const conteo = r.ultimoArqueo;
  const diferencia = conteo ? combinar(conteo.piezas, conteo.esperado, -1) : {};
  const ajustado = conteo && movimientos.some((m) => m.tipo === 'AJUSTE' && !m.anulado_at && m.id > conteo.id);
  const montoDiferencia = montoDe(diferencia);

  const q = normalizar(consulta);
  const ordenEstado = (p) => (p.porPagar > 0 ? 0 : p.porPagar < 0 ? 1 : 2);
  const filasPago = r.personas
    .filter((p) => !q || normalizar(p.nombre).includes(q))
    .sort((a, b) => ordenEstado(a) - ordenEstado(b) || a.nombre.localeCompare(b.nombre, 'es'));

  const columnasPago = [
    { id: 'nombre', encabezado: 'Empleado', celda: (p) => <b style={{ fontWeight: 500 }}>{p.nombre}</b> },
    { id: 'he', encabezado: 'Horas extra', tipo: 'num', celda: (p) => fmtMoneda(p.he) },
    { id: 'dc', encabezado: 'Desayuno y cena', tipo: 'num', celda: (p) => fmtMoneda(p.dc) },
    { id: 'al', encabezado: 'Almuerzo', tipo: 'num', celda: (p) => fmtMoneda(p.al) },
    { id: 'total', encabezado: 'Total', tipo: 'num', celda: (p) => <b>{fmtMoneda(p.total)}</b> },
    { id: 'pagado', encabezado: 'Pagado', tipo: 'num', celda: (p) => (p.pagado ? fmtMoneda(p.pagado) : '—') },
    {
      id: 'estado',
      encabezado: 'Estado',
      celda: (p) => {
        if (p.porPagar < 0) return <Insignia variante="warn">De más {fmtMoneda(-p.porPagar)}</Insignia>;
        if (p.porPagar === 0) return <Insignia variante="ok">Pagado</Insignia>;
        return (
          <span className="toolbar" style={{ flexWrap: 'nowrap' }}>
            <Insignia variante={p.pagado ? 'amber' : 'grey'}>{p.pagado ? `Falta ${fmtMoneda(p.porPagar)}` : 'Pendiente'}</Insignia>
            {esSupervisor && (
              <button
                type="button" className="btn btn-primary btn-xs" aria-label={`Pagar a ${p.nombre}`}
                onClick={() => { setFormulario(null); setPagando(p.empleado_id); }}
              >
                Pagar {fmtMoneda(p.porPagar)}
              </button>
            )}
          </span>
        );
      },
    },
  ];

  const columnasDen = [
    { id: 'den', encabezado: 'Denominación', celda: (d) => <b style={{ fontWeight: 600 }}>{etiquetaDen(d.valor)}</b> },
    { id: 'tipo', encabezado: 'Tipo', claseCelda: 'muted', celda: (d) => d.tipo },
    { id: 'piezas', encabezado: 'En caja', tipo: 'num', celda: (d) => cuantas(r.enCaja, d.valor) || '—' },
    { id: 'importe', encabezado: 'Importe', tipo: 'num', celda: (d) => (cuantas(r.enCaja, d.valor) ? fmtMoneda(d.valor * cuantas(r.enCaja, d.valor)) : '—') },
    { id: 'ideal', encabezado: 'Ideal para lo pendiente', tipo: 'num', celda: (d) => cuantas(r.ideal, d.valor) || '—' },
    {
      id: 'falta',
      encabezado: 'Falta pedir',
      tipo: 'num',
      celda: (d) => (cuantas(r.faltaPedir, d.valor) ? <Insignia variante="amber">{cuantas(r.faltaPedir, d.valor)}</Insignia> : '—'),
    },
  ];

  const columnasBitacora = [
    { id: 'hora', encabezado: 'Fecha', claseCelda: 'muted', celda: (m) => hora(m.created_at) },
    {
      id: 'mov',
      encabezado: 'Movimiento',
      celda: (m) => (
        <span>
          {MOVIMIENTOS[m.tipo].titulo}{m.empleado_nombre ? ` · ${m.empleado_nombre}` : ''}
          {m.anulado_at && <span className="faint" style={{ display: 'block', fontSize: 11.5 }}>Anulado por {m.anulado_por_nombre}: {m.motivo_anulacion}</span>}
        </span>
      ),
    },
    { id: 'piezas', encabezado: 'Piezas', claseCelda: 'muted', estiloCelda: { whiteSpace: 'normal', fontSize: 12 }, celda: (m) => textoPiezas(m.piezas) },
    {
      id: 'monto',
      encabezado: 'Monto',
      tipo: 'num',
      celda: (m) => {
        if (m.tipo === 'ARQUEO') return fmtMoneda(m.monto);
        const signo = MOVIMIENTOS[m.tipo].signo * Math.sign(m.monto || 1);
        return `${signo < 0 ? '−' : '+'}${fmtMoneda(Math.abs(m.monto))}`;
      },
    },
    { id: 'quien', encabezado: 'Registró', claseCelda: 'muted', celda: (m) => m.creado_por_nombre },
    { id: 'nota', encabezado: 'Nota', claseCelda: 'muted', estiloCelda: { whiteSpace: 'normal' }, celda: (m) => m.nota ?? '' },
    ...(esSupervisor ? [{
      id: 'acciones',
      encabezado: '',
      celda: (m) => {
        if (m.anulado_at) return null;
        if (anulando?.id !== m.id) {
          return <button type="button" className="btn btn-ghost btn-xs" aria-label={`Anular movimiento ${m.id}`} onClick={() => setAnulando({ id: m.id, motivo: '' })}>Anular</button>;
        }
        return (
          <span className="toolbar" style={{ flexWrap: 'nowrap' }}>
            <input
              className="input sm" aria-label="Motivo de la anulación" placeholder="Motivo…" autoFocus maxLength={200}
              value={anulando.motivo} onChange={(e) => setAnulando({ ...anulando, motivo: e.target.value })} style={{ width: 170 }}
            />
            <button type="button" className="btn btn-danger btn-xs" disabled={!anulando.motivo.trim() || anular.isPending} onClick={confirmarAnulacion}>Anular</button>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => setAnulando(null)}>No</button>
          </span>
        );
      },
    }] : []),
  ];

  return (
    <section className="view">
      <EncabezadoVista
        titulo="Caja de pagos"
        subtitulo={`${rangoSemanaTexto(seleccion.anio, seleccion.semana)} · ${r.pagadas} de ${r.personas.length} ${plural(r.personas.length, 'persona')} pagadas`}
      >
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Semana anterior" disabled={compararSemanas(seleccion, opciones[0]) <= 0} onClick={() => ir(desplazarSemana(seleccion, -1))}>‹</button>
        <select className="select sm" id="caja-semana" aria-label="Semana" value={claveSemana(seleccion)} onChange={(e) => ir(leerClaveSemana(e.target.value))}>
          {opciones.map((o) => <option key={claveSemana(o)} value={claveSemana(o)}>{etiquetaSemana(o, actual)}</option>)}
        </select>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Semana siguiente" disabled={compararSemanas(seleccion, actual) >= 0} onClick={() => ir(desplazarSemana(seleccion, 1))}>›</button>
        {esSupervisor && (
          <>
            <button type="button" className="btn btn-primary" onClick={() => { setPagando(null); setFormulario('ENTRADA'); }}>+ Entrada de efectivo</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setPagando(null); setFormulario('SALIDA'); }}>Salida</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setPagando(null); setFormulario('ARQUEO'); }}>Contar caja</button>
          </>
        )}
      </EncabezadoVista>

      {!esSupervisor && (
        <Alerta tipo="amber" icono="🔒">Puedes consultar la caja; registrar efectivo y pagos es solo del supervisor.</Alerta>
      )}

      <Avisos r={r} />

      {conteo && montoDiferencia === 0 && contarDiferencias(diferencia) === 0 && (
        <Alerta tipo="ok">El último conteo ({hora(conteo.created_at)}, {conteo.creado_por_nombre}) cuadró pieza por pieza con el sistema.</Alerta>
      )}
      {conteo && contarDiferencias(diferencia) > 0 && !ajustado && (
        <Alerta tipo="warn">
          <strong>El último conteo no cuadró</strong> ({hora(conteo.created_at)}, {conteo.creado_por_nombre}):{' '}
          {montoDiferencia < 0 ? `faltan ${fmtMoneda(-montoDiferencia)}` : montoDiferencia > 0 ? `sobran ${fmtMoneda(montoDiferencia)}` : 'el monto cuadra pero no las piezas'}.
          {' '}Diferencia por pieza: {textoPiezas(diferencia)}. Vuelve a contar; si se confirma, ajusta la caja al conteo para que lo pendiente se calcule con lo que de verdad hay.
          {esSupervisor && (
            <>
              {' '}
              <button
                type="button" className="btn btn-danger btn-xs" disabled={mover.isPending}
                onClick={() => registrar(
                  { tipo: 'AJUSTE', piezas: diferencia, nota: `Diferencia del conteo del ${hora(conteo.created_at)}` },
                  'Caja ajustada al conteo',
                )}
              >
                Ajustar la caja al conteo
              </button>
            </>
          )}
        </Alerta>
      )}

      <FilaKpis>
        <Kpi etiqueta="A pagar en la semana" valor={fmtMoneda(r.total)} sub={`${r.personas.length} ${plural(r.personas.length, 'persona')} · HE y comidas`} />
        <Kpi etiqueta="Pagado" valor={fmtMoneda(r.pagado)} sub={`Por pagar ${fmtMoneda(r.porPagar)} · ${r.pendientes} ${plural(r.pendientes, 'persona')}`} />
        <Kpi etiqueta="En caja" valor={fmtMoneda(r.efectivo)} sub={`Entró ${fmtMoneda(r.entradas)} · salió ${fmtMoneda(r.salidas)}${r.ajustes ? ` · ajustes ${fmtMoneda(r.ajustes)}` : ''}`} />
        <Kpi
          hero
          etiqueta={r.alTerminar < 0 ? 'Faltante al terminar' : 'Sobrante al terminar'}
          valor={fmtMoneda(Math.abs(r.alTerminar))}
          sub={r.alTerminar < 0 ? 'Falta efectivo para pagar a todos' : 'Lo que debe quedar en caja al pagar a todos'}
        />
      </FilaKpis>

      {formulario && (
        <FormularioPiezas
          key={formulario} tipo={formulario} r={r} ocupado={mover.isPending} alCancelar={() => setFormulario(null)}
          alGuardar={(datos, mensaje) => registrar({ tipo: formulario, ...datos }, mensaje, () => setFormulario(null))}
        />
      )}

      {persona && persona.porPagar > 0 && (
        <PanelPago
          key={`${persona.empleado_id}-${persona.porPagar}-${movimientos.length}`} persona={persona} r={r} ocupado={mover.isPending}
          alCancelar={() => setPagando(null)}
          alPagar={(piezas) => registrar(
            { tipo: 'PAGO', empleado_id: persona.empleado_id, piezas },
            `Pagado: ${persona.nombre} · ${fmtMoneda(persona.porPagar)}`,
            () => setPagando(null),
          )}
        />
      )}

      <Tarjeta
        titulo="Pagos de la semana"
        subtitulo="Horas extra y comidas juntas: una sola entrega exacta por persona."
        conCuerpo={false}
        accion={<input className="input sm" aria-label="Buscar empleado" placeholder="Buscar empleado…" value={consulta} onChange={(e) => setConsulta(e.target.value)} style={{ width: 200 }} />}
      >
        <Tabla
          columnas={columnasPago} filas={filasPago} clave={(p) => p.empleado_id}
          estiloFila={(p) => (p.porPagar === 0 ? { opacity: 0.6 } : undefined)}
          vacio={<tr><td colSpan={columnasPago.length}><div className="empty-state">No hay registros en esta semana.</div></td></tr>}
        />
      </Tarjeta>

      <Tarjeta titulo="Efectivo por denominación" subtitulo="Lo que debe haber en la caja según los movimientos, y lo ideal para pagar lo pendiente." conCuerpo={false}>
        <Tabla
          columnas={columnasDen} filas={DENOMINACIONES} clave={(d) => d.valor} compacta
          pie={(
            <>
              <td colSpan={2}><b>Total</b></td>
              <td className="num">{VALORES.reduce((a, v) => a + cuantas(r.enCaja, v), 0)}</td>
              <td className="num"><b>{fmtMoneda(r.efectivo)}</b></td>
              <td className="num">{fmtMoneda(montoDe(r.ideal))}</td>
              <td className="num">{montoDe(r.faltaPedir) ? fmtMoneda(montoDe(r.faltaPedir)) : '—'}</td>
            </>
          )}
        />
      </Tarjeta>

      <Tarjeta titulo="Bitácora de la caja" subtitulo="Nada se borra: un error se anula con motivo y se registra de nuevo." conCuerpo={false}>
        <Tabla
          columnas={columnasBitacora} filas={[...movimientos].reverse()} clave={(m) => m.id}
          claseFila={(m) => (m.anulado_at ? 'anulado' : undefined)}
          vacio={<tr><td colSpan={columnasBitacora.length}><div className="empty-state">Sin movimientos. Empieza registrando la entrada de efectivo.</div></td></tr>}
        />
      </Tarjeta>
    </section>
  );
}

const contarDiferencias = (piezas) => VALORES.filter((v) => cuantas(piezas, v)).length;

/** Avisos de lo que puede causar un faltante o un sobrante. */
function Avisos({ r }) {
  const avisos = [];
  // Si se pide lo que falta, ¿cuánto sobraría? (billetes grandes que no sirven para dar cambio exacto)
  const sobraria = r.efectivo + montoDe(r.faltaPedir) - r.porPagar;
  const nota = sobraria > 0 ? ` Al terminar sobrarían ${fmtMoneda(sobraria)} en billetes grandes: puedes cambiarlos en lugar de pedir más.` : '';
  for (const p of r.deMas) {
    avisos.push(
      <Alerta key={`de-mas-${p.empleado_id}`} tipo="warn">
        <strong>Se le pagó de más a {p.nombre}: {fmtMoneda(-p.porPagar)}.</strong> Sus registros cambiaron después del pago.
        Recupera el dinero, anula su pago en la bitácora y págale de nuevo el monto correcto.
      </Alerta>,
    );
  }
  if (r.porPagar > 0 && r.efectivo < r.porPagar) {
    avisos.push(
      <Alerta key="falta" tipo="warn">
        <strong>Falta efectivo:</strong> en caja hay {fmtMoneda(r.efectivo)} y faltan por pagar {fmtMoneda(r.porPagar)} ({fmtMoneda(r.porPagar - r.efectivo)} más).
        {montoDe(r.faltaPedir) > 0 && <> Para pagar exacto a todos pide: {textoPiezas(r.faltaPedir)}.{nota}</>}
      </Alerta>,
    );
  } else if (r.sinCambio.length) {
    avisos.push(
      <Alerta key="cambio" tipo="amber">
        <strong>Alcanza el dinero pero no el cambio</strong> para {r.sinCambio.length} {plural(r.sinCambio.length, 'persona')} ({nombres(r.sinCambio, r.personas)}).
        {' '}Cambia billetes grandes por: {textoPiezas(r.faltaPedir)}.
      </Alerta>,
    );
  }
  if (r.total > 0 && r.porPagar === 0 && !r.deMas.length) {
    avisos.push(
      <Alerta key="listo" tipo="ok">
        Todos pagados. Deben quedar {fmtMoneda(r.efectivo)} en caja{r.efectivo ? ` (${textoPiezas(r.enCaja)})` : ''}: cuenta la caja para confirmar.
      </Alerta>,
    );
  }
  return avisos;
}

/** Captura por denominación (entrada, salida o conteo). */
function FormularioPiezas({ tipo, r, ocupado, alGuardar, alCancelar }) {
  const [piezas, setPiezas] = useState({});
  const [nota, setNota] = useState('');
  const f = FORMULARIOS[tipo];
  const monto = montoDe(piezas);
  const esConteo = tipo === 'ARQUEO';
  const diferencia = esConteo ? montoDe(combinar(piezas, r.enCaja, -1)) : 0;

  function guardar(ev) {
    ev.preventDefault();
    const mensaje = esConteo
      ? (diferencia === 0 ? 'Conteo guardado: cuadra' : `Conteo guardado: ${diferencia < 0 ? 'faltan' : 'sobran'} ${fmtMoneda(Math.abs(diferencia))}`)
      : `${f.titulo}: ${fmtMoneda(monto)}`;
    alGuardar({ piezas: limpiar(piezas), nota }, mensaje);
  }

  return (
    <form className="card" onSubmit={guardar} aria-label={f.titulo}>
      <div className="card-header">
        <div><div className="card-title">{f.titulo}</div><div className="card-subtitle">{f.ayuda}</div></div>
        {tipo === 'ENTRADA' && montoDe(r.faltaPedir) > 0 && (
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => setPiezas(r.faltaPedir)}>Llenar con lo que falta</button>
        )}
        {tipo === 'ENTRADA' && r.efectivo === 0 && montoDe(r.ideal) > 0 && (
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => setPiezas(r.ideal)}>Llenar con lo ideal</button>
        )}
      </div>
      <div className="piezas-grid">
        {DENOMINACIONES.map((d) => (
          <label key={d.valor} className="pieza-campo">
            <span className="label">{etiquetaDen(d.valor)} <span className="faint">{d.tipo}</span></span>
            <input
              className="input" type="number" min={0} step={1} inputMode="numeric" aria-label={`Piezas de ${etiquetaDen(d.valor)}`}
              value={piezas[d.valor] ?? ''} placeholder="0"
              onChange={(e) => setPiezas({ ...piezas, [d.valor]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
            />
            {(esConteo || tipo === 'SALIDA') && <span className="pieza-ref">En sistema: {cuantas(r.enCaja, d.valor)}</span>}
          </label>
        ))}
      </div>
      <div className="form-panel">
        <div className="field" style={{ gridColumn: 'span 2' }}>
          <label className="label" htmlFor="caja-nota">Nota {tipo === 'SALIDA' && <span className="required">*</span>}</label>
          <input
            className="input" id="caja-nota" maxLength={200} value={nota} onChange={(e) => setNota(e.target.value)}
            placeholder={tipo === 'ENTRADA' ? 'Quién lo entregó, número de retiro…' : tipo === 'SALIDA' ? 'A dónde va el dinero' : 'Opcional'}
          />
        </div>
        <div className="field">
          <span className="label">Total contado</span>
          <b className="caja-total">{fmtMoneda(monto)}</b>
          {esConteo && (
            <span className={diferencia === 0 ? 'pieza-ref' : 'pieza-ref alerta'}>
              {diferencia === 0 ? `Cuadra con el sistema (${fmtMoneda(r.efectivo)})` : `${diferencia < 0 ? 'Faltan' : 'Sobran'} ${fmtMoneda(Math.abs(diferencia))} contra el sistema (${fmtMoneda(r.efectivo)})`}
            </span>
          )}
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={alCancelar}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={ocupado || (!esConteo && monto === 0) || (tipo === 'SALIDA' && !nota.trim())}>
            {f.boton}{monto ? ` · ${fmtMoneda(monto)}` : ''}
          </button>
        </div>
      </div>
    </form>
  );
}

/** Pago a una persona: la sugerencia cuida que alcance el cambio para los demás; se puede cambiar antes de confirmar. */
function PanelPago({ persona, r, ocupado, alPagar, alCancelar }) {
  const otros = r.personas
    .filter((p) => p.porPagar > 0 && p.empleado_id !== persona.empleado_id)
    .map((p) => ({ id: p.empleado_id, monto: p.porPagar }));
  const [sugerencia] = useState(() => sugerirPago(persona.porPagar, r.enCaja, otros));
  const [piezas, setPiezas] = useState(() => sugerencia?.piezas ?? {});
  const monto = montoDe(piezas);
  const sinPiezas = VALORES.filter((v) => cuantas(piezas, v) > cuantas(r.enCaja, v));
  const cuadra = monto === persona.porPagar;
  const quedarian = cuadra && !sinPiezas.length ? planificar(otros, combinar(r.enCaja, piezas, -1)).sinCambio : [];

  return (
    <div className="card" aria-label={`Pago a ${persona.nombre}`}>
      <div className="card-header">
        <div>
          <div className="card-title">Pagar a {persona.nombre}: {fmtMoneda(persona.porPagar)}</div>
          <div className="card-subtitle">
            Horas extra {fmtMoneda(persona.he)} · desayuno y cena {fmtMoneda(persona.dc)} · almuerzo {fmtMoneda(persona.al)}
            {persona.pagado ? ` · ya se le pagaron ${fmtMoneda(persona.pagado)}` : ''}
          </div>
        </div>
        {sugerencia && <button type="button" className="btn btn-ghost btn-xs" onClick={() => setPiezas(sugerencia.piezas)}>Volver a la sugerencia</button>}
      </div>
      <div className="card-body" style={{ paddingTop: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {!sugerencia && (
          <Alerta tipo="warn">Con lo que hay en caja no se puede juntar {fmtMoneda(persona.porPagar)} exacto. Registra una entrada con cambio.</Alerta>
        )}
        {sugerencia?.seguro && <Alerta tipo="ok">Sugerencia: {textoPiezas(sugerencia.piezas)}. Deja cambio exacto para todos los demás pendientes.</Alerta>}
        {sugerencia && !sugerencia.seguro && (
          <Alerta tipo="amber">
            Sugerencia: {textoPiezas(sugerencia.piezas)}. Con lo que hay no alcanza el cambio exacto para todos:
            después de este pago quedarían sin cambio {nombres(sugerencia.sinCambio, r.personas)}.
          </Alerta>
        )}
      </div>
      <div className="piezas-grid">
        {DENOMINACIONES.map((d) => (
          <label key={d.valor} className="pieza-campo">
            <span className="label">{etiquetaDen(d.valor)}</span>
            <input
              className="input" type="number" min={0} step={1} inputMode="numeric" aria-label={`Entregar piezas de ${etiquetaDen(d.valor)}`}
              value={piezas[d.valor] ?? ''} placeholder="0"
              onChange={(e) => setPiezas(limpiar({ ...piezas, [d.valor]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))}
            />
            <span className={sinPiezas.includes(d.valor) ? 'pieza-ref alerta' : 'pieza-ref'}>En caja: {cuantas(r.enCaja, d.valor)}</span>
          </label>
        ))}
      </div>
      <div className="form-panel">
        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <span className="label">Se entrega</span>
          <b className="caja-total">{fmtMoneda(monto)} <span className={cuadra ? 'pieza-ref' : 'pieza-ref alerta'}>{cuadra ? 'exacto' : `${monto > persona.porPagar ? 'sobran' : 'faltan'} ${fmtMoneda(Math.abs(monto - persona.porPagar))}`}</span></b>
          {sinPiezas.length > 0 && <span className="pieza-ref alerta">No hay suficientes piezas de {sinPiezas.map(etiquetaDen).join(', ')}.</span>}
          {quedarian.length > 0 && (
            <span className="pieza-ref alerta">Con esta entrega no alcanzaría el cambio exacto para: {nombres(quedarian, r.personas)}.</span>
          )}
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={alCancelar}>Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={ocupado || !cuadra || sinPiezas.length > 0} onClick={() => alPagar(limpiar(piezas))}>
            Confirmar pago · {fmtMoneda(persona.porPagar)}
          </button>
        </div>
      </div>
    </div>
  );
}
