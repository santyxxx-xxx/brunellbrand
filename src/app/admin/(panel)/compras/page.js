"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { obtenerClienteNavegador } from "@/lib/supabase/cliente";
import { formatearPrecio, nombreInterno } from "@/lib/utilidades";
import { TALLAS } from "@/config/tienda";

const n = (v) => Number(v) || 0;
const hoyIso = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const fechaTexto = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" });
const normalizar = (t) =>
  String(t || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const MEDIOS = ["Cuenta blu", "Banco Pichincha", "Efectivo", "Otro"];

// Compras de mercadería: lo que se paga a cada proveedor y lo que entrega (suma al stock).
// La diferencia entre pagado y recibido es el control de cada proveedor.
export default function Compras() {
  const [proveedores, setProveedores] = useState([]);
  const [pagos, setPagos] = useState([]);
  const [entregas, setEntregas] = useState([]);
  const [treinta, setTreinta] = useState([]);
  const [productos, setProductos] = useState([]);
  const [costos, setCostos] = useState({});
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [abierto, setAbierto] = useState(null);
  const [nuevoProveedor, setNuevoProveedor] = useState(false);

  async function cargar() {
    const supabase = obtenerClienteNavegador();
    const [prov, pag, ent, hist, prods, cst] = await Promise.all([
      supabase.from("proveedores").select("*").order("nombre"),
      supabase.from("proveedor_pagos").select("*").order("fecha", { ascending: false }),
      supabase
        .from("proveedor_entregas")
        .select("*, items:proveedor_entrega_items(id, producto_id, talla, cantidad, costo_unitario)")
        .order("fecha", { ascending: false }),
      supabase.from("gastos_historicos").select("fecha, valor, proveedor, descripcion").eq("categoria", "compra_mercaderia"),
      supabase.from("productos").select("*").order("nombre"),
      supabase.from("productos_costos").select("producto_id, costo"),
    ]);
    const fallo = [prov, pag, ent].find((r) => r.error);
    if (fallo) setError(fallo.error.message.includes("proveedor") ? "Falta ejecutar la actualización de la base de datos." : fallo.error.message);
    setProveedores(prov.data || []);
    setPagos(pag.data || []);
    setEntregas(ent.data || []);
    setTreinta(hist.data || []);
    setProductos(prods.data || []);
    setCostos(Object.fromEntries((cst.data || []).map((c) => [c.producto_id, Number(c.costo)])));
    setCargando(false);
  }

  useEffect(() => {
    cargar();
  }, []);

  const resumen = useMemo(() => {
    const porProveedor = {};
    for (const p of proveedores) porProveedor[p.id] = { pagado: 0, recibido: 0, prendas: 0 };
    for (const p of pagos) {
      const r = porProveedor[p.proveedor_id];
      if (!r) continue;
      r.pagadoTotal = (r.pagadoTotal || 0) + n(p.monto);
      // Los pagos anteriores a esta sección ya están en el inventario: no entran en el control
      if (p.controlado !== false) r.pagado += n(p.monto);
    }
    for (const e of entregas) {
      const r = porProveedor[e.proveedor_id];
      if (!r) continue;
      for (const i of e.items || []) {
        r.recibido += n(i.cantidad) * n(i.costo_unitario);
        r.prendas += n(i.cantidad);
      }
    }
    const total = Object.values(porProveedor).reduce(
      (t, r) => ({
        pagado: t.pagado + r.pagado,
        pagadoTotal: t.pagadoTotal + (r.pagadoTotal || 0),
        recibido: t.recibido + r.recibido,
        prendas: t.prendas + r.prendas,
      }),
      { pagado: 0, pagadoTotal: 0, recibido: 0, prendas: 0 }
    );
    return { porProveedor, total };
  }, [proveedores, pagos, entregas]);


  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-3xl">Compras de mercadería</h1>
        <button type="button" onClick={() => setNuevoProveedor(true)} className="btn-ocre px-4 py-2 text-xs">
          + Proveedor
        </button>
      </div>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Dato titulo="Pagado a proveedores" valor={formatearPrecio(resumen.total.pagadoTotal)} />
        <Dato titulo="Pagos nuevos (desde el 21 dic)" valor={formatearPrecio(resumen.total.pagado)} />
        <Dato titulo="Mercadería recibida" valor={formatearPrecio(resumen.total.recibido)} detalle={`${resumen.total.prendas} prendas a costo`} />
        <Dato
          titulo="Diferencia"
          valor={formatearPrecio(resumen.total.pagado - resumen.total.recibido)}
          detalle={textoDiferencia(resumen.total.pagado - resumen.total.recibido)}
        />
      </div>

      {nuevoProveedor && (
        <FormProveedor
          onCancelar={() => setNuevoProveedor(false)}
          onGuardado={() => {
            setNuevoProveedor(false);
            cargar();
          }}
        />
      )}

      {cargando ? (
        <p className="text-sm text-marino/60">Cargando...</p>
      ) : proveedores.length === 0 ? (
        <p className="rounded-xl bg-white p-8 text-center text-sm text-marino/60">Agrega tu primer proveedor.</p>
      ) : (
        <ul className="space-y-2">
          {proveedores.map((p) => {
            const r = resumen.porProveedor[p.id] || { pagado: 0, recibido: 0, prendas: 0 };
            const dif = r.pagado - r.recibido;
            return (
              <li key={p.id} className="overflow-hidden rounded-xl bg-white">
                <button type="button" onClick={() => setAbierto(abierto === p.id ? null : p.id)} className="flex w-full items-center justify-between gap-3 p-4 text-left">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{p.nombre}</p>
                    <p className="text-xs text-marino/60">
                      Pagado {formatearPrecio(r.pagadoTotal || 0)}
                      {(r.pagado > 0 || r.recibido > 0) && ` · Nuevos: pagado ${formatearPrecio(r.pagado)}, recibido ${formatearPrecio(r.recibido)}`}
                    </p>
                  </div>
                  {(r.pagado > 0 || r.recibido > 0) && (
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${Math.abs(dif) < 0.01 ? "bg-green-100 text-green-800" : dif > 0 ? "bg-orange-100 text-orange-800" : "bg-blue-100 text-blue-800"}`}>
                      {textoDiferencia(dif, true)}
                    </span>
                  )}
                </button>
                {abierto === p.id && (
                  <DetalleProveedor
                    proveedor={p}
                    pagos={pagos.filter((x) => x.proveedor_id === p.id)}
                    entregas={entregas.filter((x) => x.proveedor_id === p.id)}
                    productos={productos}
                    costos={costos}
                    onCambio={cargar}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function textoDiferencia(dif, corto = false) {
  if (Math.abs(dif) < 0.01) return "Al día";
  if (dif > 0) return corto ? `Nos deben ${formatearPrecio(dif)}` : "Pagado y aún no entregado";
  return corto ? `Les debemos ${formatearPrecio(-dif)}` : "Recibido y aún no pagado";
}

function FormProveedor({ onCancelar, onGuardado }) {
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [mensaje, setMensaje] = useState("");
  async function guardar(e) {
    e.preventDefault();
    if (!nombre.trim()) return setMensaje("Escribe el nombre.");
    const { error } = await obtenerClienteNavegador().from("proveedores").insert({ nombre: nombre.trim(), telefono: telefono.trim() || null });
    if (error) return setMensaje(error.message.includes("duplicate") ? "Ese proveedor ya existe." : error.message);
    onGuardado();
  }
  return (
    <form onSubmit={guardar} className="grid gap-2 rounded-xl bg-white p-4 sm:grid-cols-[2fr_1fr_auto]">
      <input className="campo" placeholder="Nombre del proveedor" value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus />
      <input className="campo" placeholder="Teléfono (opcional)" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
      <div className="flex items-center gap-2">
        <button type="submit" className="btn-marino px-4 py-2 text-xs">Guardar</button>
        <button type="button" onClick={onCancelar} className="text-xs underline">Cancelar</button>
      </div>
      {mensaje && <p className="text-xs text-red-700 sm:col-span-3">{mensaje}</p>}
    </form>
  );
}

function DetalleProveedor({ proveedor, pagos, entregas, productos, costos, onCambio }) {
  const [modo, setModo] = useState(null); // "pago" | "entrega"
  const [mensaje, setMensaje] = useState("");
  const porId = useMemo(() => new Map(productos.map((p) => [p.id, p])), [productos]);

  async function borrarPago(id) {
    if (!confirm("¿Borrar este pago?")) return;
    const { error } = await obtenerClienteNavegador().from("proveedor_pagos").delete().eq("id", id);
    if (error) return setMensaje(error.message);
    onCambio();
  }
  async function anularEntrega(e) {
    if (!confirm(e.suma_stock ? "¿Anular esta entrega? Se restan sus prendas del stock." : "¿Anular esta entrega?")) return;
    const { error } = await obtenerClienteNavegador().rpc("anular_entrega", { p_id: e.id });
    if (error) return setMensaje(error.message);
    onCambio();
  }

  return (
    <div className="space-y-4 border-t border-marino/10 bg-hueso/40 p-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setModo(modo === "pago" ? null : "pago")} className={`rounded-full px-4 py-2 text-xs font-semibold ${modo === "pago" ? "bg-marino text-white" : "bg-white"}`}>
          + Pago
        </button>
        <button type="button" onClick={() => setModo(modo === "entrega" ? null : "entrega")} className={`rounded-full px-4 py-2 text-xs font-semibold ${modo === "entrega" ? "bg-marino text-white" : "bg-white"}`}>
          + Mercadería recibida
        </button>
      </div>
      {mensaje && <p className="text-xs text-red-700">{mensaje}</p>}

      {modo === "pago" && (
        <FormPago
          proveedorId={proveedor.id}
          onListo={() => {
            setModo(null);
            onCambio();
          }}
        />
      )}
      {modo === "entrega" && (
        <FormEntrega
          proveedorId={proveedor.id}
          productos={productos}
          costos={costos}
          onListo={() => {
            setModo(null);
            onCambio();
          }}
        />
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-semibold">Pagos</p>
          {pagos.length === 0 ? (
            <p className="text-xs text-marino/60">Sin pagos.</p>
          ) : (
            <ul className="divide-y divide-marino/10 rounded-lg bg-white text-xs">
              {pagos.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span>
                    {fechaTexto(p.fecha)}
                    {p.medio && <span className="text-marino/50"> · {p.medio}</span>}
                    {p.controlado === false && <span className="text-marino/40"> · anterior</span>}
                    {p.resta_caja === false && <span className="text-marino/40"> · pagado como deuda</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    <strong>{formatearPrecio(p.monto)}</strong>
                    <button type="button" onClick={() => borrarPago(p.id)} className="text-red-700" aria-label="Borrar pago">✕</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold">Mercadería recibida</p>
          {entregas.length === 0 ? (
            <p className="text-xs text-marino/60">Sin entregas registradas.</p>
          ) : (
            <ul className="space-y-2">
              {entregas.map((e) => {
                const total = (e.items || []).reduce((s, i) => s + n(i.cantidad) * n(i.costo_unitario), 0);
                const prendas = (e.items || []).reduce((s, i) => s + n(i.cantidad), 0);
                return (
                  <li key={e.id} className="rounded-lg bg-white p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {fechaTexto(e.fecha)} · {prendas} prendas
                        {!e.suma_stock && <span className="text-marino/50"> · no sumó stock</span>}
                      </span>
                      <span className="flex items-center gap-2">
                        <strong>{formatearPrecio(total)}</strong>
                        <button type="button" onClick={() => anularEntrega(e)} className="text-red-700" aria-label="Anular entrega">✕</button>
                      </span>
                    </div>
                    <p className="mt-1 text-marino/60">
                      {(e.items || [])
                        .map((i) => `${i.cantidad} ${nombreInterno(porId.get(i.producto_id)) || "Prenda"} (${i.talla})`)
                        .join(", ")}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function FormPago({ proveedorId, onListo }) {
  const [fecha, setFecha] = useState(hoyIso());
  const [monto, setMonto] = useState("");
  const [medio, setMedio] = useState(MEDIOS[0]);
  const [conDeuda, setConDeuda] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  async function guardar(e) {
    e.preventDefault();
    const valor = Number(String(monto).replace(",", "."));
    if (!Number.isFinite(valor) || valor <= 0) return setMensaje("Escribe el monto.");
    setGuardando(true);
    const { error } = await obtenerClienteNavegador().from("proveedor_pagos").insert({ proveedor_id: proveedorId, fecha, monto: valor, medio, resta_caja: !conDeuda });
    setGuardando(false);
    if (error) return setMensaje(error.message);
    onListo();
  }
  return (
    <form onSubmit={guardar} className="grid gap-2 rounded-xl bg-white p-3 sm:grid-cols-4">
      <input type="date" className="campo py-2" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      <input className="campo py-2" inputMode="decimal" placeholder="Monto $" value={monto} onChange={(e) => setMonto(e.target.value)} autoFocus />
      <select className="campo py-2" value={medio} onChange={(e) => setMedio(e.target.value)}>
        {MEDIOS.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
      <button type="submit" disabled={guardando} className="btn-marino py-2 text-xs">{guardando ? "Guardando..." : "Guardar pago"}</button>
      <label className="flex items-start gap-2 text-xs sm:col-span-4">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-ocre" checked={conDeuda} onChange={(e) => setConDeuda(e.target.checked)} />
        <span>
          Ya se pagó como deuda en Caja y deudas
          <span className="block text-marino/50">Márcalo para que no se reste dos veces de la Reposición de Inventario.</span>
        </span>
      </label>
      {mensaje && <p className="text-xs text-red-700 sm:col-span-4">{mensaje}</p>}
    </form>
  );
}

function FormEntrega({ proveedorId, productos, costos, onListo }) {
  const [fecha, setFecha] = useState(hoyIso());
  const [sumaStock, setSumaStock] = useState(true);
  const [items, setItems] = useState([]);
  const [busqueda, setBusqueda] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");

  const resultados = useMemo(() => {
    const palabras = normalizar(busqueda).split(/\s+/).filter(Boolean);
    if (!palabras.length) return [];
    return productos
      .filter((p) => palabras.every((w) => normalizar(`${p.nombre_interno || ""} ${p.nombre} ${p.sku}`).includes(w)))
      .slice(0, 8);
  }, [busqueda, productos]);

  function agregar(p) {
    setItems((l) => [...l, { clave: `${p.id}-${Date.now()}`, producto: p, talla: TALLAS[1] || TALLAS[0], cantidad: 1, costo: costos[p.id] ?? "" }]);
    setBusqueda("");
  }
  const cambiar = (clave, campo, valor) => setItems((l) => l.map((i) => (i.clave === clave ? { ...i, [campo]: valor } : i)));
  const total = items.reduce((s, i) => s + n(i.cantidad) * n(String(i.costo).replace(",", ".")), 0);

  async function guardar() {
    if (!items.length) return setMensaje("Agrega al menos una prenda.");
    setGuardando(true);
    setMensaje("");
    const { error } = await obtenerClienteNavegador().rpc("registrar_entrega", {
      p_proveedor_id: proveedorId,
      p_fecha: fecha,
      p_nota: null,
      p_suma_stock: sumaStock,
      p_items: items.map((i) => ({
        productoId: i.producto.id,
        talla: i.talla,
        cantidad: Math.max(1, parseInt(i.cantidad, 10) || 1),
        costo: n(String(i.costo).replace(",", ".")),
      })),
    });
    setGuardando(false);
    if (error) return setMensaje(error.message);
    onListo();
  }

  return (
    <div className="space-y-3 rounded-xl bg-white p-3">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <input type="date" className="campo w-auto py-2" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-ocre" checked={sumaStock} onChange={(e) => setSumaStock(e.target.checked)} />
          Sumar al stock
        </label>
        {!sumaStock && <span className="text-marino/50">(usa esto si esas prendas ya estaban cargadas)</span>}
      </div>

      <div className="relative">
        <input className="campo py-2" placeholder="Buscar prenda para agregar..." value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        {resultados.length > 0 && (
          <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-marino/10 bg-white text-sm shadow-lg">
            {resultados.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => agregar(p)} className="block w-full px-3 py-2 text-left hover:bg-hueso">
                  {nombreInterno(p)} <span className="text-xs text-marino/50">· {formatearPrecio(p.precio)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {busqueda && resultados.length === 0 && (
          <p className="mt-1 text-xs text-marino/60">
            No existe esa prenda. <Link href="/admin/productos/nuevo" className="underline">Créala aquí</Link> (con stock en 0) y vuelve.
          </p>
        )}
      </div>

      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.clave} className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-lg bg-hueso/60 p-2 text-xs sm:grid-cols-[2fr_auto_auto_auto_auto]">
              <span className="font-medium sm:col-span-1">{nombreInterno(i.producto)}</span>
              <button type="button" onClick={() => setItems((l) => l.filter((x) => x.clave !== i.clave))} className="justify-self-end text-red-700 sm:order-last" aria-label="Quitar">✕</button>
              <select className="campo w-auto py-1.5 text-xs" value={i.talla} onChange={(e) => cambiar(i.clave, "talla", e.target.value)}>
                {TALLAS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <label className="flex items-center gap-1">
                Cant.
                <input className="campo w-14 px-2 py-1.5 text-center text-xs" inputMode="numeric" value={i.cantidad} onFocus={(e) => e.target.select()} onChange={(e) => cambiar(i.clave, "cantidad", e.target.value.replace(/\D/g, ""))} />
              </label>
              <label className="flex items-center gap-1">
                Costo $
                <input className="campo w-16 px-2 py-1.5 text-right text-xs" inputMode="decimal" value={i.costo} onFocus={(e) => e.target.select()} onChange={(e) => cambiar(i.clave, "costo", e.target.value)} />
              </label>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          Total recibido: <strong>{formatearPrecio(total)}</strong>
          <span className="text-xs text-marino/60"> · {items.reduce((s, i) => s + n(i.cantidad), 0)} prendas</span>
        </p>
        <button type="button" onClick={guardar} disabled={guardando || !items.length} className="btn-marino px-5 py-2 text-xs">
          {guardando ? "Guardando..." : "Guardar mercadería"}
        </button>
      </div>
      {mensaje && <p className="text-xs text-red-700">{mensaje}</p>}
    </div>
  );
}

function Dato({ titulo, valor, detalle }) {
  return (
    <div className="rounded-xl bg-white p-3">
      <p className="text-[11px] text-marino/60">{titulo}</p>
      <p className="mt-0.5 font-serif text-xl">{valor}</p>
      {detalle && <p className="text-[10px] text-marino/50">{detalle}</p>}
    </div>
  );
}
