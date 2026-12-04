-- Horex · 0010 (pedido del usuario, 4 dic 2026): caja de pagos.
-- · Una caja por semana pagada (anio_iso, semana), para las tres cuentas.
-- · Bitácora de movimientos; nada se borra ni se edita: un error se anula (con motivo) y se vuelve a registrar.
--     ENTRADA  efectivo que entregan a la caja (por denominación)
--     SALIDA   efectivo que sale sin ser pago (devolución a tesorería, traspaso); con nota
--     PAGO     entrega a un empleado: exactamente lo que se le debe de la semana (horas extra + comidas)
--     AJUSTE   corrección por un conteo que no cuadró (cantidades con signo); con nota
--     ARQUEO   conteo físico: no mueve dinero; guarda lo que el sistema esperaba para comparar
-- · Sólo el supervisor registra o anula. Todos los usuarios activos consultan.
-- · La base no deja que una denominación quede en negativo ni que un pago no sea el monto exacto.

create table caja_movimientos (
  id bigint generated always as identity primary key,
  anio_iso int not null,
  semana int not null check (semana between 1 and 53),
  tipo text not null check (tipo in ('ENTRADA', 'SALIDA', 'PAGO', 'AJUSTE', 'ARQUEO')),
  empleado_id bigint references empleados(id),
  piezas jsonb not null default '{}'::jsonb,   -- {"1000": 3, "20": 1}; lo normaliza el trigger
  monto numeric(12,2) not null default 0,      -- suma de las piezas (lo calcula el trigger)
  esperado jsonb,                              -- ARQUEO: lo que había según el sistema al contar
  nota text check (nota is null or char_length(nota) <= 200),
  creado_por uuid not null references usuarios(id) default usuario_actual(),
  created_at timestamptz not null default now(),
  anulado_at timestamptz,
  anulado_por uuid references usuarios(id),
  motivo_anulacion text check (motivo_anulacion is null or char_length(motivo_anulacion) <= 200),
  check ((tipo = 'PAGO') = (empleado_id is not null))
);
create index caja_semana on caja_movimientos (anio_iso, semana);

-- Lo que debe haber en la caja de una semana, por denominación (movimientos vigentes; el conteo no mueve dinero).
create function caja_saldo(p_anio int, p_semana int) returns jsonb
language sql stable set search_path = public
as $$
  select coalesce(jsonb_object_agg(d, n) filter (where n <> 0), '{}'::jsonb)
  from (
    select p.key as d,
           sum(case m.tipo when 'SALIDA' then -1 when 'PAGO' then -1 else 1 end * p.value::int) as n
    from caja_movimientos m
    cross join lateral jsonb_each_text(m.piezas) p
    where m.anio_iso = p_anio and m.semana = p_semana and m.anulado_at is null and m.tipo <> 'ARQUEO'
    group by p.key
  ) s
$$;

-- Lo que se le debe a un empleado en la semana: sus registros vigentes menos sus pagos vigentes.
create function caja_adeudo(p_empleado_id bigint, p_anio int, p_semana int) returns numeric
language sql stable set search_path = public
as $$
  select coalesce((select sum(total) from registros_horas
                   where empleado_id = p_empleado_id and anio_iso = p_anio and semana = p_semana and eliminado_at is null), 0)
       - coalesce((select sum(monto) from caja_movimientos
                   where tipo = 'PAGO' and anulado_at is null
                     and empleado_id = p_empleado_id and anio_iso = p_anio and semana = p_semana), 0)
$$;

create function caja_antes_de_insertar() returns trigger
language plpgsql
as $$
declare
  k text;
  v jsonb;
  limpio jsonb := '{}'::jsonb;
  total numeric := 0;
  debe numeric;
begin
  if not es_supervisor() then
    raise exception 'Solo el supervisor puede mover la caja.';
  end if;
  -- Un movimiento a la vez por caja: los saldos y adeudos que se revisan no cambian mientras tanto.
  perform pg_advisory_xact_lock(1010, new.anio_iso * 100 + new.semana);

  if jsonb_typeof(new.piezas) is distinct from 'object' then
    raise exception 'Las piezas no son válidas.';
  end if;
  for k, v in select key, value from jsonb_each(new.piezas) loop
    if k not in ('1000', '500', '200', '100', '50', '20', '10', '5', '2', '1') then
      raise exception 'Denominación no válida: %.', k;
    end if;
    if jsonb_typeof(v) <> 'number' or v::text !~ '^-?[0-9]+$' or abs(v::text::bigint) > 100000 then
      raise exception 'Cantidad no válida para $%.', k;
    end if;
    if new.tipo <> 'AJUSTE' and v::text::int < 0 then
      raise exception 'Las cantidades no pueden ser negativas.';
    end if;
    if v::text::int <> 0 then
      limpio := limpio || jsonb_build_object(k, v::text::int);
      total := total + k::int * v::text::int;
    end if;
  end loop;
  new.piezas := limpio;
  new.monto := total;
  new.nota := nullif(btrim(new.nota), '');

  if new.tipo <> 'ARQUEO' and limpio = '{}'::jsonb then
    raise exception 'Escribe cuántas piezas de cada denominación.';
  end if;
  if new.tipo in ('SALIDA', 'AJUSTE') and new.nota is null then
    raise exception 'Escribe una nota que explique el movimiento.';
  end if;

  if new.tipo = 'PAGO' then
    debe := caja_adeudo(new.empleado_id, new.anio_iso, new.semana);
    if debe <= 0 then
      raise exception 'Este empleado no tiene nada por cobrar en la semana %.', new.semana;
    end if;
    if total <> debe then
      raise exception 'El pago debe ser exactamente $% (se entregarían $%).', debe, total;
    end if;
  end if;
  if new.tipo = 'ARQUEO' then
    new.esperado := caja_saldo(new.anio_iso, new.semana);
  else
    new.esperado := null;
  end if;

  new.creado_por := usuario_actual();
  new.created_at := now();
  new.anulado_at := null;
  new.anulado_por := null;
  new.motivo_anulacion := null;
  return new;
end $$;

-- Lo único que cambia de un movimiento es su anulación.
create function caja_antes_de_actualizar() returns trigger
language plpgsql
as $$
begin
  if not es_supervisor() then
    raise exception 'Solo el supervisor puede anular movimientos de la caja.';
  end if;
  if old.anulado_at is not null then
    raise exception 'El movimiento ya estaba anulado.';
  end if;
  if (new.anio_iso, new.semana, new.tipo, new.empleado_id, new.piezas, new.monto, new.esperado, new.nota,
      new.creado_por, new.created_at)
     is distinct from
     (old.anio_iso, old.semana, old.tipo, old.empleado_id, old.piezas, old.monto, old.esperado, old.nota,
      old.creado_por, old.created_at) then
    raise exception 'Un movimiento de caja no se edita: anúlalo y regístralo de nuevo.';
  end if;
  if new.anulado_at is null or coalesce(btrim(new.motivo_anulacion), '') = '' then
    raise exception 'Escribe el motivo de la anulación.';
  end if;
  perform pg_advisory_xact_lock(1010, new.anio_iso * 100 + new.semana);
  new.anulado_at := now();
  new.anulado_por := usuario_actual();
  new.motivo_anulacion := btrim(new.motivo_anulacion);
  return new;
end $$;

-- Después de cada cambio: ninguna denominación puede quedar en negativo.
create function caja_revisar_saldo() returns trigger
language plpgsql
as $$
declare
  d text;
  c int;
begin
  select key, value::int into d, c
  from jsonb_each_text(caja_saldo(new.anio_iso, new.semana))
  where value::int < 0
  order by key::int desc
  limit 1;
  if found then
    raise exception 'No hay suficientes piezas de $% en la caja (faltarían %).', d, -c;
  end if;
  return null;
end $$;

create trigger caja_antes_de_insertar before insert on caja_movimientos
  for each row execute function caja_antes_de_insertar();
create trigger caja_antes_de_actualizar before update on caja_movimientos
  for each row execute function caja_antes_de_actualizar();
create trigger caja_revisar_saldo after insert or update on caja_movimientos
  for each row execute function caja_revisar_saldo();

-- Permisos (mismo esquema que 0003): leer, cualquier usuario activo; registrar y anular, sólo supervisor.
alter table caja_movimientos enable row level security;
grant select on caja_movimientos to horex_api;
grant insert (anio_iso, semana, tipo, empleado_id, piezas, nota) on caja_movimientos to horex_api;
grant update (anulado_at, motivo_anulacion) on caja_movimientos to horex_api;
create policy caja_leer on caja_movimientos for select to horex_api using (usuario_activo());
create policy caja_registrar on caja_movimientos for insert to horex_api with check (es_supervisor());
create policy caja_anular on caja_movimientos for update to horex_api using (es_supervisor()) with check (es_supervisor());
grant usage on sequence caja_movimientos_id_seq to horex_api;
grant execute on function caja_saldo(int, int), caja_adeudo(bigint, int, int),
  caja_antes_de_insertar(), caja_antes_de_actualizar(), caja_revisar_saldo() to horex_api;
revoke execute on function caja_saldo(int, int), caja_adeudo(bigint, int, int),
  caja_antes_de_insertar(), caja_antes_de_actualizar(), caja_revisar_saldo() from public;
