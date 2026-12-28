-- Horex · 0012 (pedido del usuario, 19 dic 2026): semana de pago.
-- Una semana se puede cerrar antes de terminar (un viernes o sábado, si ya no va a entrar nada). Lo que llegue
-- después ya no se rechaza: va al siguiente pago. Cada registro cuenta en la semana de su fecha mientras esté
-- abierta; si ya se cerró, en la siguiente semana abierta. La fecha real se conserva (tarifa de domingo, recibos).
-- · anio_iso/semana dejan de calcularse de la fecha: ahora son la semana de pago. Las filas existentes no cambian
--   (todas tienen la semana de su fecha). Reportes, recibos, exportación y caja ya agrupan por estas columnas.
-- · Al editar la fecha: si sigue en la misma semana, no se mueve; si no, se recalcula como al capturar.

alter table registros_horas alter column anio_iso drop expression;
alter table registros_horas alter column semana drop expression;
alter table registros_horas alter column anio_iso set not null, alter column semana set not null;

-- Primera semana abierta desde la de esa fecha. Termina siempre: no se puede cerrar una semana que no empieza.
create function semana_de_pago(p_fecha date, out anio int, out semana int)
language plpgsql stable set search_path = public
as $$
declare
  d date := p_fecha;
begin
  loop
    anio := extract(isoyear from d)::int;
    semana := extract(week from d)::int;
    exit when not semana_cerrada(anio, semana);
    d := d + 7;
  end loop;
end $$;
grant execute on function semana_de_pago(date) to horex_api;

-- ── Trigger de captura: igual que 0007, pero en vez de rechazar una semana cerrada asigna la semana de pago ──
create or replace function registros_antes_de_insertar() returns trigger
language plpgsql
as $$
declare
  e empleados;
begin
  if usuario_actual() is null or not usuario_activo() then
    raise exception 'Sesión no válida: vuelve a iniciar sesión.';
  end if;
  if not puede_capturar() then
    raise exception 'Tu usuario es de solo consulta: no puede capturar registros.';
  end if;
  select * into e from empleados where id = new.empleado_id;
  if not found then
    raise exception 'El empleado no existe.';
  end if;
  if not e.activo then
    raise exception '% está inactivo: no se le pueden capturar registros.', e.nombre;
  end if;
  if new.fecha > hoy_merida() then
    raise exception 'No se pueden capturar fechas futuras.';
  end if;
  select p.anio, p.semana into new.anio_iso, new.semana from semana_de_pago(new.fecha) p;

  if not e.genera_he then
    new.tipo_clave := null;
    new.horas := 0;
    new.tarifa_aplicada := 0;
    new.tarifa_manual := false;
  elsif new.tarifa_manual then
    if not es_supervisor() then
      raise exception 'Solo el supervisor puede poner una tarifa manual.';
    end if;
    if coalesce(btrim(new.nota), '') = '' then
      raise exception 'La tarifa manual necesita una nota que explique el motivo.';
    end if;
  else
    new.tarifa_aplicada := calcular_tarifa(new.empleado_id, new.fecha, new.tipo_clave);
  end if;

  new.monto_desayuno := (select valor from parametros where clave = 'monto_desayuno');
  new.monto_almuerzo := (select valor from parametros where clave = 'monto_almuerzo');
  new.monto_cena := (select valor from parametros
                     where clave = case when e.grupo = 'Eventual' then 'monto_cena_eventual' else 'monto_cena' end);
  new.capturado_por := usuario_actual();
  new.created_at := now();
  new.eliminado_at := null;
  new.eliminado_por := null;
  return new;
end $$;

-- ── Trigger de edición: igual que 0005, más la semana de pago ──
create or replace function registros_antes_de_actualizar() returns trigger
language plpgsql
as $$
declare
  e empleados;
begin
  if old.eliminado_at is not null then
    raise exception 'El registro ya estaba eliminado.';
  end if;
  if (new.empleado_id, new.monto_desayuno, new.monto_almuerzo, new.monto_cena, new.capturado_por, new.created_at)
     is distinct from
     (old.empleado_id, old.monto_desayuno, old.monto_almuerzo, old.monto_cena, old.capturado_por, old.created_at) then
    raise exception 'No se puede cambiar el empleado: elimina el registro y vuelve a capturarlo.';
  end if;
  if not es_supervisor() then
    raise exception 'Solo el supervisor puede editar o eliminar registros.';
  end if;

  -- Borrado lógico: sólo eso, sin otros cambios.
  if new.eliminado_at is not null then
    if (new.fecha, new.tipo_clave, new.horas, new.tarifa_aplicada, new.tarifa_manual, new.nota,
        new.desayuno, new.almuerzo, new.cena)
       is distinct from
       (old.fecha, old.tipo_clave, old.horas, old.tarifa_aplicada, old.tarifa_manual, old.nota,
        old.desayuno, old.almuerzo, old.cena) then
      raise exception 'Al eliminar no se puede cambiar nada más del registro.';
    end if;
    new.anio_iso := old.anio_iso;
    new.semana := old.semana;
    new.eliminado_at := now();
    new.eliminado_por := usuario_actual();
    return new;
  end if;

  -- Edición.
  if new.fecha > hoy_merida() then
    raise exception 'No se pueden capturar fechas futuras.';
  end if;
  -- Semana de pago: se conserva salvo que la fecha nueva caiga en otra semana.
  new.anio_iso := old.anio_iso;
  new.semana := old.semana;
  if new.fecha is distinct from old.fecha
     and (extract(isoyear from new.fecha)::int, extract(week from new.fecha)::int) is distinct from (old.anio_iso, old.semana) then
    select p.anio, p.semana into new.anio_iso, new.semana from semana_de_pago(new.fecha) p;
  end if;
  select * into e from empleados where id = new.empleado_id;

  if not e.genera_he or new.tipo_clave is null then
    -- Puesto sin horas extra, o registro de sólo alimentos.
    new.tipo_clave := null;
    new.horas := 0;
    new.tarifa_aplicada := 0;
    new.tarifa_manual := false;
    new.nota := null;
  elsif new.tarifa_manual then
    if coalesce(btrim(new.nota), '') = '' then
      raise exception 'La tarifa manual necesita una nota que explique el motivo.';
    end if;
  else
    new.nota := null;
    if old.tarifa_manual or old.tipo_clave is null
       or (new.tipo_clave, new.fecha) is distinct from (old.tipo_clave, old.fecha) then
      new.tarifa_aplicada := calcular_tarifa(new.empleado_id, new.fecha, new.tipo_clave);
    else
      new.tarifa_aplicada := old.tarifa_aplicada; -- conserva la tarifa con que se capturó
    end if;
  end if;

  new.editado_at := now();
  new.editado_por := usuario_actual();
  return new;
end $$;
