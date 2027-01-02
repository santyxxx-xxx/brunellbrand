"use client";

// Editar, devolver prendas o eliminar una venta (solo el administrador)
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { obtenerClienteNavegador } from "@/lib/supabase/cliente";
import { CIUDADES } from "@/config/envios";
import { formatearPrecio, aNumero } from "@/lib/utilidades";

const METODOS = [
  ["efectivo", "Efectivo"],
  ["transferencia", "Transferencia"],
  ["tarjeta", "Tarjeta / PayPhone"],
];
const TIPOS = { edicion: "Edición", devolucion: "Devolución", eliminacion: "Eliminación" };

export default function EditarVenta({ pedido, items, onCambio }) {
  const router = useRouter();
  const [modo, setModo] = useState(null); // "editar" | "devolver" | null
  const [equipo, setEquipo] = useState([]);
  const [cambios, setCambios] = useState([]);
  const [form, setForm] = useState(null);
  const [devolver, setDevolver] = useState({});
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState(null);

  async function cargarCambios() {
    const { data } = await obtenerClienteNavegador()
      .from("ventas_cambios")
      .select("id, tipo, monto, motivo, usuario, creado_en")
      .eq("order_id", pedido.id)
      .order("creado_en", { ascending: false });
    setCambios(data || []);
  }

  useEffect(() => {
    obtenerClienteNavegador()
      .rpc("equipo_vendedores")
      .then(({ data }) => setEquipo(data || []));
    cargarCambios();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido.id]);

  function abrirEditar() {
    const enLista = CIUDADES.some((c) => c.ciudad === pedido.ciudad);
    setForm({
      cliente_nombre: pedido.cliente_nombre || "",
      cliente_telefono: pedido.cliente_telefono === "-" ? "" : pedido.cliente_telefono || "",
      ciudad: enLista ? pedido.ciudad : pedido.ciudad ? "Otra ciudad" : "",
      otraCiudad: enLista ? "" : pedido.ciudad || "",
      metodo_pago: pedido.metodo_pago === "payphone" ? "tarjeta" : pedido.metodo_pago || "efectivo",
      vendedor: pedido.vendedor_nombre || "",
      comision_activa: Boolean(pedido.comision_para),
      comision_pct: pedido.comision_pct ? String(Number(pedido.comision_pct)) : "20",
      comision_para: pedido.comision_para || "",
      items: items.map((i) => ({ id: i.id, nombre: i.nombre, talla: i.talla, cantidad: String(i.cantidad), precio: Number(i.precio_unitario).toFixed(2) })),
    });
    setMotivo("");
    setMensaje(null);
    setModo("editar");
  }

  function abrirDevolver() {
    setDevolver(Object.fromEntries(items.map((i) => [i.id, 0])));
    setMotivo("");
    setMensaje(null);
    setModo("devolver");
  }

  async function llamar(fn, args, exito) {
    setGuardando(true);
    setMensaje(null);
    const { data, error } = await obtenerClienteNavegador().rpc(fn, args);
    setGuardando(false);
    if (error) return setMensaje({ ok: false, texto: error.message });
    exito(data);
  }

  function guardarEdicion(e) {
    e.preventDefault();
    const ciudad = form.ciudad === "Otra ciudad" ? form.otraCiudad.trim() : form.ciudad;
    const pct = form.comision_activa ? aNumero(form.comision_pct) : null;
    const datos = {
      cliente_nombre: form.cliente_nombre,
      cliente_telefono: form.cliente_telefono,
      ciudad,
      provincia: CIUDADES.find((c) => c.ciudad === form.ciudad)?.provincia || null,
      metodo_pago: form.metodo_pago,
      comision_pct: pct,
      comision_para: form.comision_activa ? form.comision_para : null,
      items: form.items.map((i) => ({ id: i.id, cantidad: Number(i.cantidad), precio: aNumero(i.precio) })),
    };
    if (form.vendedor && form.vendedor !== pedido.vendedor_nombre) datos.vendedor = form.vendedor;
    llamar("editar_venta", { p_order_id: pedido.id, p_datos: datos, p_tipo: "edicion", p_motivo: motivo || null }, (r) => {
      setModo(null);
      setMensaje({ ok: true, texto: `Venta actualizada. Total: ${formatearPrecio(r.total)}.` });
      onCambio();
      cargarCambios();
    });
  }

  function guardarDevolucion(e) {
    e.preventDefault();
    const lista = items
      .filter((i) => n(devolver[i.id]) > 0)
      .map((i) => ({ id: i.id, cantidad: i.cantidad - n(devolver[i.id]) }));
    if (!lista.length) return setMensaje({ ok: false, texto: "Elige cuántas prendas devolvió el cliente." });
    const todo = items.every((i) => n(devolver[i.id]) >= i.cantidad);
    if (todo) {
      if (!confirm("El cliente devolvió todo. ¿Eliminar la venta y devolver las prendas al stock?")) return;
      return llamar("eliminar_venta", { p_order_id: pedido.id, p_motivo: motivo || "Devolución total", p_devolver_stock: true }, () =>
        router.push("/admin/pedidos")
      );
    }
    llamar("editar_venta", { p_order_id: pedido.id, p_datos: { items: lista }, p_tipo: "devolucion", p_motivo: motivo || null }, (r) => {
      setModo(null);
      setMensaje({ ok: true, texto: `Devolución registrada: ${formatearPrecio(r.antes - r.total)}. Las prendas volvieron al stock.` });
      onCambio();
      cargarCambios();
    });
  }

  function eliminar() {
    const razon = prompt("¿Por qué se elimina esta venta? (opcional)", "");
    if (razon === null) return;
    if (!confirm(`¿Eliminar la venta #${pedido.numero} de ${formatearPrecio(pedido.total)}? Las prendas vuelven al stock y ya no cuenta en el dashboard.`)) return;
    llamar("eliminar_venta", { p_order_id: pedido.id, p_motivo: razon || null, p_devolver_stock: true }, () => router.push("/admin/pedidos"));
  }

  if (pedido.estado === "cancelado") return null;
  const campo = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <section className="rounded-xl bg-white p-5 text-sm">
      <h2 className="etiqueta mb-3">Editar o devolver</h2>
      {!modo && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={abrirEditar} className="btn-marino px-4 py-2 text-xs">Editar venta</button>
          <button type="button" onClick={abrirDevolver} className="btn-borde px-4 py-2 text-xs">Registrar devolución</button>
          <button type="button" onClick={eliminar} disabled={guardando} className="rounded-full border border-red-300 px-4 py-2 text-xs font-semibold text-red-700">
            Eliminar venta
          </button>
        </div>
      )}

      {modo === "editar" && form && (
        <form onSubmit={guardarEdicion} className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <input className="campo" placeholder="Nombre del cliente" {...campo("cliente_nombre")} />
            <input className="campo" placeholder="Teléfono" inputMode="tel" {...campo("cliente_telefono")} />
            <select className="campo" {...campo("ciudad")}>
              <option value="">Ciudad de entrega</option>
              {CIUDADES.map((c) => (
                <option key={c.ciudad} value={c.ciudad}>{c.ciudad}</option>
              ))}
            </select>
            {form.ciudad === "Otra ciudad" && <input className="campo" placeholder="¿Qué ciudad?" {...campo("otraCiudad")} />}
            <select className="campo" {...campo("metodo_pago")}>
              {METODOS.map(([v, t]) => (
                <option key={v} value={v}>{t}</option>
              ))}
            </select>
            <select className="campo" {...campo("vendedor")}>
              {[...new Set([pedido.vendedor_nombre, ...equipo].filter(Boolean))].map((x) => (
                <option key={x} value={x}>Vendió: {x}</option>
              ))}
            </select>
          </div>

          <div className="rounded-lg bg-hueso p-3">
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                className="h-4 w-4 accent-ocre"
                checked={form.comision_activa}
                onChange={(e) =>
                  setForm({ ...form, comision_activa: e.target.checked, comision_para: form.comision_para || equipo.find((x) => x !== form.vendedor) || "" })
                }
              />
              Comisión
            </label>
            {form.comision_activa && (
              <div className="mt-2 grid grid-cols-[1fr_6rem] gap-2">
                <select className="campo" {...campo("comision_para")}>
                  {equipo.filter((x) => x !== form.vendedor).map((x) => (
                    <option key={x} value={x}>{x}</option>
                  ))}
                </select>
                <label className="flex items-center gap-1">
                  <input className="campo text-right" inputMode="decimal" {...campo("comision_pct")} />%
                </label>
              </div>
            )}
          </div>

          <div>
            <p className="mb-1 text-xs font-semibold">Prendas</p>
            <ul className="space-y-2">
              {form.items.map((i, k) => (
                <li key={i.id} className="grid grid-cols-[1fr_4rem_5.5rem] items-center gap-2 text-xs">
                  <span className="truncate">{i.nombre} · {i.talla}</span>
                  <input
                    className="campo px-2 py-1.5 text-center"
                    inputMode="numeric"
                    value={i.cantidad}
                    onChange={(e) => setForm({ ...form, items: form.items.map((x, j) => (j === k ? { ...x, cantidad: e.target.value.replace(/\D/g, "") } : x)) })}
                  />
                  <label className="flex items-center gap-1">
                    $
                    <input
                      className="campo px-2 py-1.5 text-right"
                      inputMode="decimal"
                      value={i.precio}
                      onChange={(e) => setForm({ ...form, items: form.items.map((x, j) => (j === k ? { ...x, precio: e.target.value } : x)) })}
                    />
                  </label>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[11px] text-marino/50">Si cambias una cantidad, el stock se ajusta solo. Pon 0 para quitar una prenda.</p>
          </div>

          <input className="campo" placeholder="Motivo del cambio (opcional)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <div className="flex gap-2">
            <button type="submit" disabled={guardando} className="btn-ocre px-5 py-2 text-xs">{guardando ? "Guardando..." : "Guardar cambios"}</button>
            <button type="button" onClick={() => setModo(null)} className="text-xs underline">Cancelar</button>
          </div>
        </form>
      )}

      {modo === "devolver" && (
        <form onSubmit={guardarDevolucion} className="space-y-3">
          <p className="text-xs text-marino/60">¿Cuántas prendas devolvió el cliente? Vuelven al stock y se restan de la venta.</p>
          <ul className="space-y-2">
            {items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate">
                  {i.nombre} · {i.talla} · {formatearPrecio(i.precio_unitario)}
                </span>
                <span className="flex shrink-0 items-center rounded-full border border-marino/20">
                  <button type="button" className="h-8 w-8" onClick={() => setDevolver({ ...devolver, [i.id]: Math.max(0, n(devolver[i.id]) - 1) })}>−</button>
                  <span className="w-10 text-center font-semibold">{n(devolver[i.id])}/{i.cantidad}</span>
                  <button type="button" className="h-8 w-8" onClick={() => setDevolver({ ...devolver, [i.id]: Math.min(i.cantidad, n(devolver[i.id]) + 1) })}>+</button>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-sm">
            Se devuelve al cliente:{" "}
            <strong>{formatearPrecio(items.reduce((s, i) => s + n(devolver[i.id]) * Number(i.precio_unitario), 0))}</strong>
          </p>
          <input className="campo" placeholder="Motivo (opcional, ej. talla incorrecta)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <div className="flex gap-2">
            <button type="submit" disabled={guardando} className="btn-ocre px-5 py-2 text-xs">{guardando ? "Guardando..." : "Registrar devolución"}</button>
            <button type="button" onClick={() => setModo(null)} className="text-xs underline">Cancelar</button>
          </div>
        </form>
      )}

      {mensaje && (
        <p className={`mt-3 rounded-lg p-3 text-sm ${mensaje.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{mensaje.texto}</p>
      )}

      {cambios.length > 0 && (
        <div className="mt-4 border-t border-marino/10 pt-3">
          <p className="mb-1 text-xs font-semibold">Historial de cambios</p>
          <ul className="space-y-1 text-xs text-marino/70">
            {cambios.map((c) => (
              <li key={c.id}>
                {new Date(c.creado_en).toLocaleString("es-EC", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {TIPOS[c.tipo]}
                {Number(c.monto) !== 0 && ` · ${Number(c.monto) > 0 ? "−" : "+"}${formatearPrecio(Math.abs(Number(c.monto)))}`}
                {c.usuario && ` · ${c.usuario}`}
                {c.motivo && ` · ${c.motivo}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function n(v) {
  return Number(v) || 0;
}
