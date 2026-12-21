-- =====================================================================
-- BRUNEL BRAND · FASE 11
--   1. Compras de mercadería noviembre–diciembre 2026 con su fecha real (14 transferencias, $10,706.95).
--      Reemplaza el registro único de $8.942 que estaba en diciembre.
--   2. Aporte a Brunel por categoría: camisas y demás $3; chaquetas y sacos de lana $10.
--      Se aplica a las ventas desde noviembre 2026.
-- =====================================================================

-- 1. COMPRAS
delete from public.gastos_historicos where clave_origen = 'manual-compra-nov-dic-2026';

insert into public.gastos_historicos (origen, clave_origen, fecha, categoria, tipo_original, descripcion, proveedor, metodo_pago, valor)
values
('manual', 'manual-compra-01-2026-11-26', '2026-11-26', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Cuenta blu 06:56:11', 'Ulloa Ochoa Gabriel Nicolas', 'transferencia', 2840.00),
('manual', 'manual-compra-02-2026-11-26', '2026-11-26', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Cuenta blu 13:15:46', 'Espinar Hasing Silvia Susana', 'transferencia', 672.00),
('manual', 'manual-compra-03-2026-11-26', '2026-11-26', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Banco Pichincha', 'Espinar Hasing Silvia Susana', 'transferencia', 544.00),
('manual', 'manual-compra-04-2026-12-03', '2026-12-03', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Cuenta blu 09:37:36', 'Ulloa Ochoa Gabriel Nicolas', 'transferencia', 2000.00),
('manual', 'manual-compra-05-2026-12-04', '2026-12-04', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Cuenta blu 08:30:22', 'Espinar Hasing Silvia Susana', 'transferencia', 1606.51),
('manual', 'manual-compra-06-2026-12-04', '2026-12-04', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Banco Pichincha', 'Ulloa Ochoa Gabriel Nicolas', 'transferencia', 500.00),
('manual', 'manual-compra-07-2026-12-08', '2026-12-08', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Cuenta blu 09:37:19', 'Ulloa Ochoa Gabriel Nicolas', 'transferencia', 780.00),
('manual', 'manual-compra-08-2026-12-09', '2026-12-09', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Banco Pichincha', 'Ulloa Ochoa Gabriel Nicolas', 'transferencia', 375.00),
('manual', 'manual-compra-09-2026-12-09', '2026-12-09', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Banco Pichincha', 'Espinar Hasing Silvia Susana', 'transferencia', 121.21),
('manual', 'manual-compra-10-2026-12-09', '2026-12-09', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Banco Pichincha', 'Ulloa Ochoa Gabriel Nicolas', 'transferencia', 15.23),
('manual', 'manual-compra-11-2026-12-16', '2026-12-16', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Banco Pichincha', 'Ulloa Ochoa Gabriel Nicolas', 'transferencia', 780.00),
('manual', 'manual-compra-12-2026-12-17', '2026-12-17', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Banco Pichincha', 'Espinar Hasing Silvia Susana', 'transferencia', 108.00),
('manual', 'manual-compra-13-2026-12-17', '2026-12-17', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Cuenta blu 16:55:58', 'Ulloa Ochoa Gabriel Nicolas', 'transferencia', 290.00),
('manual', 'manual-compra-14-2026-12-17', '2026-12-17', 'compra_mercaderia', 'Compra de mercadería', 'Transferencia Cuenta blu 17:00:37', 'Ulloa Ochoa Gabriel Nicolas', 'transferencia', 75.00)
on conflict (clave_origen) do nothing;

-- 2. APORTE POR CATEGORÍA
alter table public.categorias add column if not exists aporte numeric(10,2) check (aporte is null or aporte >= 0);
update public.categorias set aporte = 10 where slug in ('chaquetas', 'sacos-de-lana');

-- Aporte de una prenda: el de su categoría (o la principal); si no tiene, el general ($3)
create or replace function public.aporte_producto(p_producto_id uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(
    (select coalesce(c.aporte, padre.aporte)
       from public.productos p
       left join public.categorias c on c.id = p.categoria_id
       left join public.categorias padre on padre.id = c.parent_id
      where p.id = p_producto_id),
    (select (valor #>> '{}')::numeric from public.configuracion where clave = 'aporte_por_prenda'),
    3);
$$;
grant execute on function public.aporte_producto(uuid) to authenticated, service_role;

-- Cada prenda vendida guarda su aporte (como el costo): cambios futuros no alteran ventas pasadas
alter table public.order_items add column if not exists aporte_unitario numeric(10,2);

create or replace function public.order_items_aporte()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.aporte_unitario is null and new.producto_id is not null then
    new.aporte_unitario := public.aporte_producto(new.producto_id);
  end if;
  return new;
end $$;
drop trigger if exists order_items_aporte on public.order_items;
create trigger order_items_aporte before insert on public.order_items
  for each row execute function public.order_items_aporte();

-- Ventas desde noviembre: se recalcula el aporte según la categoría
update public.order_items i set aporte_unitario = public.aporte_producto(i.producto_id)
from public.orders o
where o.id = i.order_id and i.producto_id is not null
  and (o.creado_en at time zone 'America/Guayaquil')::date >= date '2026-11-01';

-- 3. BALANCE: el aporte de cada venta es la suma del aporte de cada prenda
create or replace function public.balance_datos(p_desde date default null, p_hasta date default null)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  tz constant text := 'America/Guayaquil';
  hoy date := (now() at time zone tz)::date;
  desde date;
  hasta date := coalesce(p_hasta, hoy);
  mes_ref date := date_trunc('month', coalesce(p_hasta, hoy))::date;
  resultado jsonb;
  aporte_cfg numeric := coalesce((select (valor #>> '{}')::numeric from public.configuracion where clave = 'aporte_por_prenda'), 3);
begin
  if not (public.es_admin_total() or public.es_servicio()) then
    raise exception 'Solo el administrador puede ver el balance.' using errcode = '42501';
  end if;

  select coalesce(p_desde, least(
           (select min(fecha) from public.ventas_historicas),
           (select min(mes) from public.ventas_resumen_mensual),
           (select min((coalesce(pagado_en, creado_en) at time zone tz)::date) from public.orders),
           hoy))
    into desde;

  with
  -- Todas las ventas, viejas y nuevas, con la misma forma
  ventas as (
    select 'historico'::text as canal, h.fecha, h.vendedor, h.metodo_pago, h.estado,
           h.valor, h.costo, h.cliente_nombre as cliente,
           h.valor as valor_productos,
           coalesce((select sum(i.cantidad) from public.ventas_historicas_items i where i.venta_id = h.id), 0) as unidades,
           -- Aporte a Brunel: desde noviembre 2026 depende de la categoría (camisas $3, chaquetas y sacos $10)
           (select coalesce(sum(i.cantidad * case when h.fecha >= date '2026-11-01'
                                                  then public.aporte_producto(ph.producto_id) else aporte_cfg end), 0)
              from public.ventas_historicas_items i
              left join public.prendas_historicas ph on ph.clave = i.prenda_clave and ph.estado in ('automatico', 'confirmado')
              where i.venta_id = h.id) as aporte_total,
           (select case when bool_and(pc.producto_id is not null)
                        then sum(i.cantidad * coalesce(pc.costo_reposicion, pc.costo)) end
              from public.ventas_historicas_items i
              left join public.prendas_historicas ph on ph.clave = i.prenda_clave and ph.estado in ('automatico', 'confirmado')
              left join public.productos_costos pc on pc.producto_id = ph.producto_id
              where i.venta_id = h.id) as reposicion
    from public.ventas_historicas h
    union all
    select o.canal,
           (coalesce(o.pagado_en, o.creado_en) at time zone tz)::date,
           coalesce(o.vendedor_nombre, case when o.canal = 'web' then 'Tienda online' else 'Sin vendedor' end),
           coalesce(o.metodo_pago, 'payphone'),
           case when o.estado = 'por_cobrar' then 'por_cobrar' else 'pagado' end,
           o.total,
           (select case when bool_and(i.costo_unitario is not null) then sum(i.costo_unitario * i.cantidad) end
              from public.order_items i where i.order_id = o.id),
           case when o.canal = 'web' or o.cliente_nombre <> 'Cliente en tienda' then o.cliente_nombre end,
           o.subtotal,
           coalesce((select sum(i.cantidad) from public.order_items i where i.order_id = o.id), 0),
           coalesce((select sum(i.cantidad * coalesce(i.aporte_unitario, o.aporte_por_prenda, aporte_cfg))
                       from public.order_items i where i.order_id = o.id), 0),
           (select case when bool_and(coalesce(pc.costo_reposicion, pc.costo, i.costo_unitario) is not null)
                        then sum(i.cantidad * coalesce(pc.costo_reposicion, pc.costo, i.costo_unitario)) end
              from public.order_items i
              left join public.productos_costos pc on pc.producto_id = i.producto_id
              where i.order_id = o.id)
    from public.orders o
    where o.estado in ('pagado', 'por_cobrar', 'enviado', 'entregado')
  ),
  -- Reparto de cada venta: a la empresa vuelve el costo + el aporte por prenda; el resto es del vendedor
  reparto as (
    select ventas.*,
           aporte_total as aporte,
           case when costo is not null then valor_productos - costo - aporte_total end as ganancia_vendedor,
           case when costo is not null then costo + aporte_total - coalesce(reposicion, costo) end as saldo_empresa
    from ventas
  ),
  v as (select * from reparto where fecha between desde and hasta),

  -- Prendas vendidas, viejas y nuevas. En el historial, el valor por prenda solo
  -- se conoce si la venta tuvo una sola línea (dato exacto, sin repartir montos).
  lineas as (
    select h.fecha,
           coalesce(case when ph.estado in ('automatico', 'confirmado') then ph.producto_id::text end, 'h:' || i.prenda_clave) as prenda_id,
           coalesce(case when ph.estado in ('automatico', 'confirmado') then coalesce(pr.nombre_interno, pr.nombre) end, ph.nombre, i.nombre_original) as nombre,
           i.cantidad,
           case when n.lineas = 1 then h.valor end as valor,
           case when n.lineas = 1 then h.costo end as costo
    from public.ventas_historicas_items i
    join public.ventas_historicas h on h.id = i.venta_id
    join (select venta_id, count(*) as lineas from public.ventas_historicas_items group by venta_id) n on n.venta_id = h.id
    left join public.prendas_historicas ph on ph.clave = i.prenda_clave
    left join public.productos pr on pr.id = ph.producto_id
    union all
    select (coalesce(o.pagado_en, o.creado_en) at time zone tz)::date,
           coalesce(i.producto_id::text, 's:' || i.sku),
           coalesce(pr.nombre_interno, pr.nombre, i.nombre),
           i.cantidad, i.subtotal, i.costo_unitario * i.cantidad
    from public.order_items i
    join public.orders o on o.id = i.order_id and o.estado in ('pagado', 'por_cobrar', 'enviado', 'entregado')
    left join public.productos pr on pr.id = i.producto_id
  ),
  l as (select * from lineas where fecha between desde and hasta),

  mensual_detalle as (
    select date_trunc('month', fecha)::date as mes,
           sum(valor) as ventas,
           sum(valor - costo) filter (where costo is not null) as utilidad,
           count(*) as n,
           sum(unidades) as prendas
    from ventas group by 1
  ),
  -- Meses con detalle (Treinta y panel) + meses que solo tienen el total anotado (2024–2025)
  mensual as (
    select mes, ventas, utilidad, n, prendas, 'detalle'::text as fuente from mensual_detalle
    union all
    select r.mes, r.ventas, null, null, r.prendas, 'notas' from public.ventas_resumen_mensual r
    where not exists (select 1 from mensual_detalle d where d.mes = r.mes)
  ),
  prendas as (
    select prenda_id, min(nombre) as nombre,
           sum(cantidad) as unidades,
           sum(valor) as ventas,
           sum(valor - costo) filter (where valor is not null and costo is not null) as utilidad,
           sum(cantidad) filter (where valor is not null) as unidades_con_valor
    from l group by prenda_id
  )

  select jsonb_build_object(
    'desde', desde,
    'hasta', hasta,
    'primera_venta', (select min(fecha) from ventas),

    'resumen', (
      select jsonb_build_object(
        'ventas', coalesce(sum(valor), 0),
        'n', count(*),
        'utilidad', coalesce(sum(valor - costo) filter (where costo is not null), 0),
        'ventas_con_costo', coalesce(sum(valor) filter (where costo is not null), 0),
        'ticket', coalesce(round(avg(valor), 2), 0)
      ) from v),

    'diario', coalesce((
      select jsonb_agg(d order by d.fecha) from (
        select fecha, sum(valor) as ventas, sum(valor - costo) filter (where costo is not null) as utilidad, count(*) as n
        from v group by fecha
      ) d), '[]'::jsonb),

    'mensual', coalesce((
      select jsonb_agg(jsonb_build_object('mes', to_char(mes, 'YYYY-MM'), 'ventas', ventas, 'utilidad', utilidad, 'n', n, 'prendas', prendas, 'fuente', fuente) order by mes)
      from mensual where mes between date_trunc('month', desde) and date_trunc('month', hasta)), '[]'::jsonb),

    'comparacion', jsonb_build_object(
      'mes', to_char(mes_ref, 'YYYY-MM'),
      'actual',   (select jsonb_build_object('ventas', coalesce(ventas, 0), 'utilidad', utilidad, 'n', n, 'prendas', prendas, 'fuente', fuente) from (select 1) x left join mensual on mes = mes_ref),
      'anterior', (select jsonb_build_object('ventas', coalesce(ventas, 0), 'utilidad', utilidad, 'n', n, 'prendas', prendas, 'fuente', fuente) from (select 1) x left join mensual on mes = (mes_ref - interval '1 month')::date),
      'anio_anterior', (select jsonb_build_object('ventas', coalesce(ventas, 0), 'utilidad', utilidad, 'n', n, 'prendas', prendas, 'fuente', fuente) from (select 1) x left join mensual on mes = (mes_ref - interval '1 year')::date),
      'hay_anio_anterior', exists (select 1 from mensual where mes <= (mes_ref - interval '1 year')::date)
    ),

    'por_vendedor', coalesce((select jsonb_agg(x order by x.ventas desc) from (
        select vendedor as nombre, sum(valor) as ventas, sum(valor - costo) filter (where costo is not null) as utilidad, count(*) as n
        from v group by vendedor) x), '[]'::jsonb),
    'por_metodo', coalesce((select jsonb_agg(x order by x.ventas desc) from (
        select coalesce(metodo_pago, 'sin dato') as nombre, sum(valor) as ventas, count(*) as n from v group by 1) x), '[]'::jsonb),
    'por_estado', coalesce((select jsonb_agg(x order by x.ventas desc) from (
        select estado as nombre, sum(valor) as ventas, count(*) as n from v group by 1) x), '[]'::jsonb),
    'por_canal', coalesce((select jsonb_agg(x order by x.ventas desc) from (
        select canal as nombre, sum(valor) as ventas, count(*) as n from v group by 1) x), '[]'::jsonb),

    'dias_semana', coalesce((select jsonb_agg(x order by x.dia) from (
        select extract(isodow from fecha)::int as dia, sum(valor) as ventas, count(*) as n
        from v group by 1) x), '[]'::jsonb),

    'clientes', coalesce((select jsonb_agg(x) from (
        select min(cliente) as nombre, count(*) as compras, sum(valor) as ventas, max(fecha) as ultima
        from v where cliente is not null and trim(cliente) <> ''
        group by lower(trim(cliente))
        order by sum(valor) desc limit 10) x), '[]'::jsonb),

    'prendas_vendidas', coalesce((select jsonb_agg(x) from (
        select * from prendas order by unidades desc, ventas desc nulls last limit 15) x), '[]'::jsonb),
    'prendas_rentables', coalesce((select jsonb_agg(x) from (
        select * from prendas where utilidad is not null order by utilidad desc limit 15) x), '[]'::jsonb),

    'prendas_mensual', coalesce((select jsonb_agg(x order by x.mes) from (
        select to_char(date_trunc('month', l.fecha), 'YYYY-MM') as mes, l.prenda_id, min(l.nombre) as nombre, sum(l.cantidad) as unidades
        from l
        where l.prenda_id in (select prenda_id from prendas order by unidades desc limit 6)
        group by 1, 2) x), '[]'::jsonb),

    'poco_movimiento', coalesce((select jsonb_agg(x) from (
        select coalesce(p.nombre_interno, p.nombre) as nombre, p.sku, coalesce(sum(pt.stock), 0) as stock,
               coalesce((select sum(cantidad) from l where l.prenda_id = p.id::text), 0) as unidades
        from public.productos p
        left join public.producto_tallas pt on pt.producto_id = p.id
        where p.activo
        group by p.id
        having coalesce((select sum(cantidad) from l where l.prenda_id = p.id::text), 0) <= 1
        order by 4 asc, 3 desc
        limit 25) x), '[]'::jsonb),

    -- Totales por año (todo el historial; 2024–2025 vienen de las notas mensuales)
    'anual', coalesce((select jsonb_agg(x order by x.anio) from (
        select extract(year from mes)::int as anio, sum(ventas) as ventas, sum(prendas) as prendas,
               sum(n) as n, sum(utilidad) as utilidad,
               bool_or(fuente = 'notas') as con_notas, count(*) filter (where ventas > 0) as meses
        from mensual group by 1) x), '[]'::jsonb),

    'aporte_por_prenda', aporte_cfg,

    'ganancias', coalesce((select jsonb_agg(x order by x.ganancia desc nulls last) from (
        select vendedor as nombre, sum(valor) as ventas, sum(unidades) as prendas, sum(costo) as costo,
               sum(aporte) as aporte, sum(ganancia_vendedor) as ganancia, count(*) as n,
               count(*) filter (where costo is null) as sin_costo
        from v group by vendedor) x), '[]'::jsonb),

    'ganancias_mensual', coalesce((select jsonb_agg(x order by x.mes, x.nombre) from (
        select to_char(date_trunc('month', fecha), 'YYYY-MM') as mes, vendedor as nombre,
               sum(valor) as ventas, sum(unidades) as prendas, sum(ganancia_vendedor) as ganancia
        from v group by 1, 2) x), '[]'::jsonb),

    'empresa', (select jsonb_build_object(
        'costo_devuelto', coalesce(sum(costo), 0),
        'aportes', coalesce(sum(aporte), 0),
        'reposicion', coalesce(sum(coalesce(reposicion, costo)), 0),
        'saldo', coalesce(sum(saldo_empresa), 0),
        'prendas', coalesce(sum(unidades), 0)) from v),

    'empresa_mensual', coalesce((select jsonb_agg(x order by x.mes) from (
        select to_char(m.mes, 'YYYY-MM') as mes, m.costo_devuelto, m.aportes, m.reposicion, m.saldo,
               coalesce(g.total, 0) as compras
        from (
          select date_trunc('month', fecha) as mes,
                 sum(costo) as costo_devuelto, sum(aporte) as aportes,
                 sum(coalesce(reposicion, costo)) as reposicion, sum(saldo_empresa) as saldo
          from v group by 1
        ) m
        left join (
          select date_trunc('month', fecha) as mes, sum(valor) as total
          from public.gastos_historicos where categoria = 'compra_mercaderia' group by 1
        ) g on g.mes = m.mes) x), '[]'::jsonb),

    'inventario', (select jsonb_build_object(
        'prendas', coalesce(sum(pt.stock), 0),
        'a_costo', coalesce(sum(pt.stock * pc.costo), 0),
        'a_reposicion', coalesce(sum(pt.stock * coalesce(pc.costo_reposicion, pc.costo)), 0),
        'sin_costo', coalesce(sum(pt.stock) filter (where pc.producto_id is null), 0))
      from public.producto_tallas pt
      join public.productos p on p.id = pt.producto_id
      left join public.productos_costos pc on pc.producto_id = p.id
      where pt.talla in ('S', 'M', 'L') and pt.stock > 0),

    -- Prendas que se venden y se están acabando (ritmo de los últimos 60 días)
    'reponer_pronto', coalesce((select jsonb_agg(x) from (
        select coalesce(p.nombre_interno, p.nombre) as nombre, pt.talla, pt.stock, r.unidades_60d,
               round(pt.stock / (r.unidades_60d / 60.0)) as dias
        from public.producto_tallas pt
        join public.productos p on p.id = pt.producto_id and p.activo
        join (
          select producto_id, talla, sum(cantidad) as unidades_60d from (
            select ph.producto_id, i.talla, i.cantidad
            from public.ventas_historicas_items i
            join public.ventas_historicas h on h.id = i.venta_id and h.fecha > hoy - 60
            join public.prendas_historicas ph on ph.clave = i.prenda_clave and ph.estado in ('automatico', 'confirmado')
            union all
            select i.producto_id, i.talla, i.cantidad
            from public.order_items i
            join public.orders o on o.id = i.order_id and o.estado in ('pagado', 'por_cobrar', 'enviado', 'entregado')
            where (coalesce(o.pagado_en, o.creado_en) at time zone tz)::date > hoy - 60
          ) u group by 1, 2
        ) r on r.producto_id = pt.producto_id and r.talla = pt.talla
        where pt.talla in ('S', 'M', 'L') and pt.stock <= 3
        order by pt.stock / (r.unidades_60d / 60.0) asc, r.unidades_60d desc
        limit 10) x), '[]'::jsonb),

    -- Stock que no se vendió en el periodo (plata quieta, a costo)
    'plata_quieta', (select jsonb_build_object(
        'total', coalesce(sum(valor), 0), 'productos', count(*),
        'top', coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'stock', stock, 'valor', valor) order by valor desc) filter (where rn <= 5), '[]'::jsonb))
      from (
        select coalesce(p.nombre_interno, p.nombre) as nombre, sum(pt.stock) as stock, sum(pt.stock) * coalesce(max(pc.costo), 0) as valor,
               row_number() over (order by sum(pt.stock) * coalesce(max(pc.costo), 0) desc) as rn
        from public.productos p
        join public.producto_tallas pt on pt.producto_id = p.id and pt.talla in ('S', 'M', 'L')
        left join public.productos_costos pc on pc.producto_id = p.id
        where p.activo and not exists (select 1 from l where l.prenda_id = p.id::text)
        group by p.id
        having sum(pt.stock) > 0
      ) q),

    'gastos', jsonb_build_object(
      'compras_mercaderia', coalesce((select sum(valor) from public.gastos_historicos where categoria = 'compra_mercaderia' and fecha between desde and hasta), 0),
      'operativos', coalesce((select sum(valor) from public.gastos_historicos where categoria = 'operativo' and fecha between desde and hasta), 0),
      'abonos', coalesce((select sum(valor) from public.gastos_historicos where categoria = 'abono_gasto' and fecha between desde and hasta), 0),
      'compras_mensual', coalesce((select jsonb_agg(x order by x.mes) from (
          select to_char(date_trunc('month', fecha), 'YYYY-MM') as mes, sum(valor) as total
          from public.gastos_historicos where categoria = 'compra_mercaderia' and fecha between desde and hasta
          group by 1) x), '[]'::jsonb)
    )
  ) into resultado;

  return resultado;
end $$;

revoke execute on function public.balance_datos(date, date) from public, anon;
grant execute on function public.balance_datos(date, date) to authenticated, service_role;

