-- Horex · 0009 (pedido del usuario, 3 nov 2026): actividad opcional por registro (p. ej. "montaje y desmontaje").
-- Va al final de la referencia de los almuerzos en la exportación para el ERP. Vacía = null.

alter table registros_horas
  add column actividad text
    check (actividad is null or char_length(btrim(actividad)) between 1 and 60);

-- La vista usa r.*: se vuelve a crear para que incluya la columna nueva (misma definición que 0008).
drop view v_registros;
create view v_registros with (security_invoker = true) as
select r.*, e.nombre, e.puesto, e.grupo, e.reclutador, e.imss,
       coalesce(t.etiqueta, 'Solo alimentos') as tipo_etiqueta,
       u.nombre as capturado_por_nombre
from registros_horas r
join empleados e on e.id = r.empleado_id
left join tipos_hora t on t.clave = r.tipo_clave
join usuarios u on u.id = r.capturado_por
where r.eliminado_at is null;
grant select on v_registros to horex_api;

grant insert (actividad), update (actividad) on registros_horas to horex_api;
