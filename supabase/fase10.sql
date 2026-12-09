-- =====================================================================
-- BRUNEL BRAND · FASE 10
--   1. Rol "vendedor": solo ve Productos (sin editar) y Vender, al precio de lista.
--   2. Invitación al equipo: al crear su cuenta con el correo invitado, queda como vendedor.
--   3. Rentabilidad por categoría para el dashboard.
--   4. Compra de mercadería noviembre–diciembre 2026 ($8.942).
-- Se puede ejecutar más de una vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. PERMISOS: editar es solo del admin; el vendedor solo vende
-- ---------------------------------------------------------------------
do $$
declare
  t record;
begin
  for t in select * from (values
    ('productos', 'Admin crea productos', 'insert'), ('productos', 'Admin edita productos', 'update'), ('productos', 'Admin borra productos', 'delete'),
    ('producto_tallas', 'Admin crea tallas', 'insert'), ('producto_tallas', 'Admin edita tallas', 'update'), ('producto_tallas', 'Admin borra tallas', 'delete'),
    ('categorias', 'Admin crea categorías', 'insert'), ('categorias', 'Admin edita categorías', 'update'), ('categorias', 'Admin borra categorías', 'delete'),
    ('paginas', 'Admin crea páginas', 'insert'), ('paginas', 'Admin edita páginas', 'update'),
    ('tarifas_envio', 'Admin crea tarifas', 'insert'), ('tarifas_envio', 'Admin edita tarifas', 'update'), ('tarifas_envio', 'Admin borra tarifas', 'delete'),
    ('orders', 'Admin edita pedidos', 'update')
  ) as x(tabla, nombre, accion)
  loop
    execute format('drop policy if exists %I on public.%I', t.nombre, t.tabla);
    if t.accion = 'insert' then
      execute format('create policy %I on public.%I for insert with check (public.es_admin_total())', t.nombre, t.tabla);
    elsif t.accion = 'update' then
      execute format('create policy %I on public.%I for update using (public.es_admin_total()) with check (public.es_admin_total())', t.nombre, t.tabla);
    else
      execute format('create policy %I on public.%I for delete using (public.es_admin_total())', t.nombre, t.tabla);
    end if;
  end loop;
end $$;

-- Pedidos y datos de clientes: el vendedor solo ve las ventas que él registró
drop policy if exists "Cliente ve sus pedidos" on public.orders;
create policy "Cliente ve sus pedidos" on public.orders for select
  using (user_id = auth.uid() or public.es_admin_total() or vendedor_id = auth.uid());

drop policy if exists "Ver productos del pedido" on public.order_items;
create policy "Ver productos del pedido" on public.order_items for select
  using (exists (select 1 from public.orders o where o.id = order_items.order_id
                 and (o.user_id = auth.uid() or public.es_admin_total() or o.vendedor_id = auth.uid())));

drop policy if exists "Cliente ve su perfil" on public.perfiles_clientes;
create policy "Cliente ve su perfil" on public.perfiles_clientes for select
  using (user_id = auth.uid() or public.es_admin_total());

drop policy if exists "Admin ve pagos" on public.order_payments;
create policy "Admin ve pagos" on public.order_payments for select using (public.es_admin_total());

-- Fotos: solo el admin sube o borra
drop policy if exists "Admin sube fotos de productos" on storage.objects;
create policy "Admin sube fotos de productos" on storage.objects for insert
  with check (bucket_id = 'productos' and public.es_admin_total());
drop policy if exists "Admin reemplaza fotos de productos" on storage.objects;
create policy "Admin reemplaza fotos de productos" on storage.objects for update
  using (bucket_id = 'productos' and public.es_admin_total());
drop policy if exists "Admin borra fotos de productos" on storage.objects;
create policy "Admin borra fotos de productos" on storage.objects for delete
  using (bucket_id = 'productos' and public.es_admin_total());

-- Venta rápida: el vendedor vende siempre al precio de lista (el admin puede cambiarlo)
create or replace function public.registrar_venta_tienda(
  p_items jsonb,
  p_metodo_pago text default null,
  p_cliente_nombre text default null,
  p_cliente_telefono text default null,
  p_notas text default null,
  p_entrega text default 'personal',
  p_cobrado boolean default true
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_vendedor text;
  v_order_id uuid;
  v_numero bigint;
  v_total numeric(10,2) := 0;
  v_linea record;
  v_stock int;
  v_prod record;
  v_entrega text := coalesce(nullif(p_entrega, ''), 'personal');
  v_cobrado boolean := coalesce(p_cobrado, true);
  v_estado text;
begin
  if not public.es_admin() then
    raise exception 'No tienes permiso para registrar ventas.' using errcode = '42501';
  end if;
  if v_entrega not in ('personal', 'domicilio', 'servientrega') then
    raise exception 'Elige cómo se entrega la prenda.';
  end if;
  if v_cobrado and (p_metodo_pago is null or p_metodo_pago not in ('efectivo', 'transferencia', 'tarjeta')) then
    raise exception 'Elige un método de pago válido.';
  end if;
  if p_metodo_pago is not null and p_metodo_pago not in ('efectivo', 'transferencia', 'tarjeta') then
    raise exception 'Elige un método de pago válido.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta no tiene productos.';
  end if;

  for v_linea in
    select (e->>'productoId')::uuid as producto_id,
           upper(e->>'talla') as talla,
           sum((e->>'cantidad')::int) as cantidad,
           min((e->>'precio')::numeric) as precio_min
    from jsonb_array_elements(p_items) e
    group by 1, 2
  loop
    if v_linea.cantidad is null or v_linea.cantidad < 1 or v_linea.precio_min is null or v_linea.precio_min < 0 then
      raise exception 'Revisa las cantidades y los precios.';
    end if;
    select coalesce(nombre_interno, nombre) as nombre into v_prod from public.productos where id = v_linea.producto_id;
    if not found then raise exception 'Un producto ya no existe.'; end if;
    select stock into v_stock from public.producto_tallas
      where producto_id = v_linea.producto_id and talla = v_linea.talla
      for update;
    if coalesce(v_stock, 0) < v_linea.cantidad then
      raise exception 'Stock insuficiente: % talla % (quedan %).', v_prod.nombre, v_linea.talla, coalesce(v_stock, 0);
    end if;
  end loop;

  select coalesce(a.nombre, split_part(u.email, '@', 1)) into v_vendedor
  from public.admins a join auth.users u on u.id = a.user_id
  where a.user_id = auth.uid();

  v_estado := case when not v_cobrado then 'por_cobrar'
                   when v_entrega = 'personal' then 'entregado'
                   else 'pagado' end;

  insert into public.orders (
    canal, vendedor_id, vendedor_nombre, metodo_pago, estado, entrega,
    cliente_nombre, cliente_correo, cliente_telefono,
    provincia, ciudad, sector, direccion,
    envio_metodo, envio_nombre, costo_envio, subtotal, total,
    notas_internas, correos_enviados
  ) values (
    'tienda', auth.uid(), v_vendedor, p_metodo_pago, 'pendiente_pago', v_entrega,
    coalesce(nullif(trim(p_cliente_nombre), ''), 'Cliente en tienda'), '-',
    coalesce(nullif(trim(p_cliente_telefono), ''), '-'),
    'Pichincha', 'Quito', 'Tienda', 'Venta en tienda',
    'tienda',
    case v_entrega when 'personal' then 'Entrega personal' when 'domicilio' then 'A domicilio' else 'Servientrega' end,
    0, 0, 0,
    nullif(trim(p_notas), ''), true
  )
  returning id, numero into v_order_id, v_numero;

  insert into public.order_items
    (order_id, producto_id, sku, nombre, talla, imagen, precio_unitario, cantidad, subtotal, costo_unitario)
  select v_order_id, p.id, p.sku, coalesce(p.nombre_interno, p.nombre), upper(e->>'talla'), p.imagenes[1],
         -- El rol vendedor siempre vende al precio de lista; solo el admin puede cambiarlo
         round(case when public.es_admin_total() then (e->>'precio')::numeric else p.precio end, 2),
         (e->>'cantidad')::int,
         round(case when public.es_admin_total() then (e->>'precio')::numeric else p.precio end * (e->>'cantidad')::int, 2),
         c.costo
  from jsonb_array_elements(p_items) e
  join public.productos p on p.id = (e->>'productoId')::uuid
  left join public.productos_costos c on c.producto_id = p.id;

  select coalesce(sum(subtotal), 0) into v_total from public.order_items where order_id = v_order_id;

  -- Al salir de "pendiente_pago" el trigger descuenta el stock
  update public.orders
    set subtotal = v_total, total = v_total, estado = v_estado
    where id = v_order_id;

  return jsonb_build_object('id', v_order_id, 'numero', v_numero, 'total', v_total, 'vendedor', v_vendedor, 'estado', v_estado);
end $$;


-- ---------------------------------------------------------------------
-- 2. INVITACIONES AL EQUIPO
--    Al crear su cuenta (brunelbrand.com/cuenta) con el correo invitado, la persona
--    queda registrada con ese rol. Si ya tenía cuenta, se agrega en el acto.
-- ---------------------------------------------------------------------
create table if not exists public.invitaciones_equipo (
  correo   text primary key,
  rol      text not null default 'vendedor' check (rol in ('admin', 'vendedor')),
  nombre   text,
  creado_en timestamptz not null default now()
);
alter table public.invitaciones_equipo enable row level security;
revoke all on public.invitaciones_equipo from anon, authenticated;

create or replace function public.aceptar_invitacion_equipo()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  inv record;
begin
  select * into inv from public.invitaciones_equipo where correo = lower(new.email);
  if found then
    insert into public.admins (user_id, rol, nombre) values (new.id, inv.rol, inv.nombre)
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists aceptar_invitacion_equipo on auth.users;
create trigger aceptar_invitacion_equipo after insert on auth.users
  for each row execute function public.aceptar_invitacion_equipo();

insert into public.invitaciones_equipo (correo, rol) values ('mjve2907@gmail.com', 'vendedor')
on conflict (correo) do update set rol = excluded.rol;

-- Si ya tiene cuenta, queda como vendedor ahora mismo
insert into public.admins (user_id, rol, nombre)
select u.id, i.rol, i.nombre from auth.users u join public.invitaciones_equipo i on i.correo = lower(u.email)
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------
-- 3. RENTABILIDAD POR CATEGORÍA
--    En ventas de Treinta con varias prendas, el valor y el costo se reparten entre
--    las prendas según su precio de lista (en Treinta no se anotó el valor de cada una).
-- ---------------------------------------------------------------------
create or replace function public.rentabilidad_categorias(p_desde date default null, p_hasta date default null)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  tz constant text := 'America/Guayaquil';
  desde date := coalesce(p_desde, '2000-01-01');
  hasta date := coalesce(p_hasta, (now() at time zone tz)::date);
begin
  if not public.es_admin_total() then
    raise exception 'Solo el administrador puede ver la rentabilidad.' using errcode = '42501';
  end if;

  return coalesce((
    with cat as (
      -- Categoría principal de cada producto
      select p.id as producto_id, coalesce(padre.nombre, c.nombre, 'Sin categoría') as categoria
      from public.productos p
      left join public.categorias c on c.id = p.categoria_id
      left join public.categorias padre on padre.id = c.parent_id
    ),
    historico as (
      select h.id as venta_id, h.valor, h.costo, i.cantidad,
             case when ph.estado in ('automatico', 'confirmado') then ph.producto_id end as producto_id,
             i.cantidad * coalesce(pr.precio, 1) as peso
      from public.ventas_historicas h
      join public.ventas_historicas_items i on i.venta_id = h.id
      left join public.prendas_historicas ph on ph.clave = i.prenda_clave
      left join public.productos pr on pr.id = ph.producto_id and ph.estado in ('automatico', 'confirmado')
      where h.fecha between desde and hasta
    ),
    lineas as (
      select coalesce(cat.categoria, 'Prendas que ya no están en el catálogo') as categoria,
             x.cantidad,
             x.valor * x.peso / nullif(sum(x.peso) over (partition by x.venta_id), 0) as valor,
             x.costo * x.peso / nullif(sum(x.peso) over (partition by x.venta_id), 0) as costo
      from historico x left join cat on cat.producto_id = x.producto_id
      union all
      select coalesce(cat.categoria, 'Sin categoría'), i.cantidad, i.subtotal, i.costo_unitario * i.cantidad
      from public.order_items i
      join public.orders o on o.id = i.order_id
      left join cat on cat.producto_id = i.producto_id
      where o.estado in ('por_cobrar', 'pagado', 'enviado', 'entregado')
        and (o.creado_en at time zone tz)::date between desde and hasta
    ),
    ventas as (
      select categoria, sum(cantidad) as unidades, round(sum(valor), 2) as ventas,
             round(sum(costo), 2) as costo,
             round(sum(valor - costo) filter (where costo is not null), 2) as utilidad,
             round(sum(valor) filter (where costo is not null), 2) as ventas_con_costo
      from lineas group by categoria
    ),
    inventario as (
      select cat.categoria, sum(pt.stock) as prendas, round(sum(pt.stock * coalesce(pc.costo, 0)), 2) as a_costo
      from public.producto_tallas pt
      join cat on cat.producto_id = pt.producto_id
      left join public.productos_costos pc on pc.producto_id = pt.producto_id
      where pt.stock > 0 and pt.talla in ('S', 'M', 'L')
      group by cat.categoria
    )
    select jsonb_agg(jsonb_build_object(
             'categoria', coalesce(v.categoria, i.categoria),
             'unidades', coalesce(v.unidades, 0),
             'ventas', coalesce(v.ventas, 0),
             'costo', coalesce(v.costo, 0),
             'utilidad', v.utilidad,
             'ventas_con_costo', v.ventas_con_costo,
             'inventario_prendas', coalesce(i.prendas, 0),
             'inventario_costo', coalesce(i.a_costo, 0))
           order by coalesce(v.ventas, 0) desc)
    from ventas v full join inventario i on i.categoria = v.categoria
  ), '[]'::jsonb);
end $$;

revoke execute on function public.rentabilidad_categorias(date, date) from public, anon;
grant execute on function public.rentabilidad_categorias(date, date) to authenticated;

-- ---------------------------------------------------------------------
-- 4. COMPRA DE MERCADERÍA NUEVA (noviembre–diciembre 2026)
-- ---------------------------------------------------------------------
insert into public.gastos_historicos (origen, clave_origen, fecha, categoria, tipo_original, descripcion, valor)
select 'manual', 'manual-compra-nov-dic-2026', '2026-12-01', 'compra_mercaderia', 'Compra de mercadería',
       'Compra de mercadería nueva (noviembre y diciembre 2026)', 8942
where not exists (select 1 from public.gastos_historicos where clave_origen = 'manual-compra-nov-dic-2026');
