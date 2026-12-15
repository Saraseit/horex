-- Horex · 0011 (pedido del usuario, 15 dic 2026): la hora especial se paga distinto según el grupo, cualquier día.
-- · P. Fijo: la tarifa del tipo (Especial $80, Muerta especial $40).
-- · Eventual: parametros.tarifa_especial_eventual ($70; antes sólo aplicaba en domingo, tarifa_domingo_eventual)
--   y, para la muerta especial, la mitad: parametros.tarifa_muerta_especial_eventual ($35).
-- Los registros ya capturados conservan su tarifa (pedido del usuario: los 2 especiales de eventuales de la
-- semana 50 se quedan en $80). Sólo cambia lo que se capture desde ahora o se edite cambiando tipo o fecha.

update parametros
set clave = 'tarifa_especial_eventual', valor = 70,
    descripcion = 'Tarifa por hora del personal eventual en horas especiales (hora 11 en adelante o domingo)'
where clave = 'tarifa_domingo_eventual';

insert into parametros (clave, valor, descripcion) values
  ('tarifa_especial_eventual', 70, 'Tarifa por hora del personal eventual en horas especiales (hora 11 en adelante o domingo)'),
  ('tarifa_muerta_especial_eventual', 35, 'Tarifa por hora del personal eventual en hora muerta especial (mitad de la especial)')
on conflict (clave) do nothing;

-- El almuerzo ya no lleva "criterio por confirmar" (pedido del usuario, 15 dic 2026).
update parametros set descripcion = 'Monto del almuerzo' where clave = 'monto_almuerzo';

/*
  Tarifa por hora según empleado y tipo:
  | Situación                         | P. Fijo | Eventual                                       |
  | Normal (local o foránea)          | tipo    | tipo                                           |
  | Especial (hora 11+ o domingo)     | tipo    | parametros.tarifa_especial_eventual            |
  | Muerta                            | tipo    | tipo                                           |
  | Muerta especial                   | tipo    | parametros.tarifa_muerta_especial_eventual     |
  Puestos sin horas extra y registros "Solo alimentos": 0.
*/
create or replace function calcular_tarifa(p_empleado_id bigint, p_fecha date, p_tipo_clave text) returns numeric
language plpgsql stable security definer set search_path = public
as $$
declare
  e empleados;
  t tipos_hora;
begin
  if p_tipo_clave is null then
    return 0;
  end if;
  select * into e from empleados where id = p_empleado_id;
  if not found then
    raise exception 'El empleado % no existe.', p_empleado_id;
  end if;
  if not e.genera_he then
    return 0;
  end if;
  select * into t from tipos_hora where clave = p_tipo_clave;
  if not found then
    raise exception 'Tipo de hora desconocido: %', p_tipo_clave;
  end if;
  if e.grupo = 'Eventual' and p_tipo_clave like 'ESPECIAL%' then
    return (select valor from parametros where clave = 'tarifa_especial_eventual');
  end if;
  if e.grupo = 'Eventual' and p_tipo_clave = 'MUERTA_ESPECIAL' then
    return (select valor from parametros where clave = 'tarifa_muerta_especial_eventual');
  end if;
  return t.tarifa;
end $$;
