"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { obtenerClienteNavegador } from "@/lib/supabase/cliente";
import { refrescarTienda } from "@/lib/admin";
import { lanzarConfeti } from "@/lib/confeti";
import { aNumero, formatearPrecio, ordenarTallas, stockTotal } from "@/lib/utilidades";
import { CIUDADES } from "@/config/envios";

const CLIENTE_VACIO = { nombre: "", telefono: "", ciudad: "", otraCiudad: "" };
const ciudadFinal = (c) => (c.ciudad === "Otra ciudad" ? c.otraCiudad.trim() : c.ciudad);

const METODOS = [
  { valor: "efectivo", texto: "Efectivo", icono: "💵" },
  { valor: "transferencia", texto: "Transferencia", icono: "🏦" },
  { valor: "tarjeta", texto: "Tarjeta", icono: "💳" },
];

const ENTREGAS = [
  { valor: "personal", texto: "Personal", icono: "🤝" },
  { valor: "domicilio", texto: "A domicilio", icono: "🛵" },
  { valor: "servientrega", texto: "Servientrega", icono: "📦" },
];

const ESTADO_VENTA = {
  entregado: "Entregada y cobrada",
  pagado: "Cobrada · falta enviar (síguela en Pedidos)",
  por_cobrar: "Por cobrar",
};

const ORDENES = [
  { clave: "nombre", texto: "A–Z" },
  { clave: "stock", texto: "Más stock" },
  { clave: "precio", texto: "Mayor precio" },
];

// Venta en tienda: categoría o búsqueda → talla y cantidad → cobrar.
// En el celular el cobro va en una hoja inferior; en la compu, en un panel a la derecha.
export default function NuevaVenta() {
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState("");
  const [categoria, setCategoria] = useState(null); // id de categoría principal
  const [subcategoria, setSubcategoria] = useState(null);
  const [soloConStock, setSoloConStock] = useState(true);
  const [orden, setOrden] = useState("nombre");
  const [elegido, setElegido] = useState(null); // producto en la hoja de "agregar"
  const [lineas, setLineas] = useState([]);
  const [cobrando, setCobrando] = useState(false);
  const [metodo, setMetodo] = useState("efectivo");
  const [entrega, setEntrega] = useState("personal");
  const [cobrado, setCobrado] = useState(true);
  const [cliente, setCliente] = useState(CLIENTE_VACIO);
  const [comision, setComision] = useState({ activa: false, pct: "20", para: "" });
  const [equipo, setEquipo] = useState([]);
  const [miNombre, setMiNombre] = useState("");
  const [duenoCliente, setDuenoCliente] = useState(null); // dueño del cliente escrito (si existe)

  // Cada cliente tiene un dueño: se consulta al escribir el nombre
  useEffect(() => {
    const nombre = cliente.nombre.trim();
    if (nombre.length < 3) return setDuenoCliente(null);
    const t = setTimeout(async () => {
      const { data } = await obtenerClienteNavegador().rpc("dueno_cliente", { p_nombre: nombre });
      setDuenoCliente(data?.dueno || null);
    }, 350);
    return () => clearTimeout(t);
  }, [cliente.nombre]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [exito, setExito] = useState(null);
  const [esAdminTotal, setEsAdminTotal] = useState(false);
  const [costos, setCostos] = useState({}); // producto_id -> costo (solo admin)
  const [aporteUnit, setAporteUnit] = useState(3);
  const buscador = useRef(null);

  async function cargar() {
    const supabase = obtenerClienteNavegador();
    const [{ data: prods }, cats] = await Promise.all([
      supabase
        .from("productos")
        .select("*, tallas:producto_tallas(talla, stock)")
        .order("nombre"),
      supabase.from("categorias").select("id, nombre, parent_id, orden, aporte").order("orden"),
    ]);
    let listaCats = cats.data;
    // Sin la columna "aporte" (falta la fase 11): se cargan sin ella
    if (cats.error && /aporte/.test(cats.error.message || "")) {
      const r = await supabase.from("categorias").select("id, nombre, parent_id, orden").order("orden");
      listaCats = r.data;
    } else if (cats.error) {
      const r = await supabase.from("categorias").select("id, nombre, orden").order("orden");
      listaCats = r.data;
    }
    // Costos y aporte por prenda: solo el rol admin puede leerlos
    const [{ data: rol }, { data: nombresEquipo }] = await Promise.all([supabase.rpc("mi_rol"), supabase.rpc("equipo_vendedores")]);
    setMiNombre(rol?.nombre || "");
    setEquipo((nombresEquipo || []).filter((x) => x !== rol?.nombre));
    if (rol?.rol === "admin") {
      setEsAdminTotal(true);
      const [{ data: cs }, { data: conf }] = await Promise.all([
        supabase.from("productos_costos").select("producto_id, costo"),
        supabase.from("configuracion").select("valor").eq("clave", "aporte_por_prenda").maybeSingle(),
      ]);
      setCostos(Object.fromEntries((cs || []).map((c) => [c.producto_id, Number(c.costo)])));
      if (conf && Number.isFinite(Number(conf.valor))) setAporteUnit(Number(conf.valor));
    }
    // En el panel se trabaja con el nombre interno (proveedor, jerga…)
    setProductos(
      (prods || [])
        .map((p) => ({ ...p, nombreWeb: p.nombre, nombre: p.nombre_interno || p.nombre }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    );
    setCategorias((listaCats || []).map((c) => ({ ...c, parent_id: c.parent_id ?? null })));
    setCargando(false);
  }

  useEffect(() => {
    cargar();
  }, []);

  const principales = categorias.filter((c) => !c.parent_id);
  const hijas = categoria ? categorias.filter((c) => c.parent_id === categoria) : [];

  const conteoPorCategoria = useMemo(() => {
    const cuenta = {};
    for (const p of productos) {
      if (soloConStock && stockTotal(p.tallas) === 0) continue;
      const cat = categorias.find((c) => c.id === p.categoria_id);
      const principal = cat?.parent_id || cat?.id;
      if (principal) cuenta[principal] = (cuenta[principal] || 0) + 1;
      if (cat?.parent_id) cuenta[cat.id] = (cuenta[cat.id] || 0) + 1;
    }
    return cuenta;
  }, [productos, categorias, soloConStock]);

  const resultados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    let lista = productos;
    if (q) {
      lista = lista.filter(
        (p) => p.nombre.toLowerCase().includes(q) || p.nombreWeb.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
      );
    } else if (subcategoria) {
      lista = lista.filter((p) => p.categoria_id === subcategoria);
    } else if (categoria) {
      const ids = [categoria, ...hijas.map((h) => h.id)];
      lista = lista.filter((p) => ids.includes(p.categoria_id));
    }
    if (soloConStock && !q) lista = lista.filter((p) => stockTotal(p.tallas) > 0);
    const ordenada = [...lista];
    if (orden === "stock") ordenada.sort((a, b) => stockTotal(b.tallas) - stockTotal(a.tallas));
    else if (orden === "precio") ordenada.sort((a, b) => Number(b.precio) - Number(a.precio));
    // Con búsqueda, primero los que tienen stock
    if (q) ordenada.sort((a, b) => (stockTotal(b.tallas) > 0) - (stockTotal(a.tallas) > 0));
    return ordenada;
  }, [productos, busqueda, categoria, subcategoria, hijas, soloConStock, orden]);

  const total = lineas.reduce((s, l) => s + l.precio * l.cantidad, 0);
  const prendas = lineas.reduce((s, l) => s + l.cantidad, 0);
  const enCarrito = useMemo(() => {
    const m = {};
    for (const l of lineas) m[l.productoId] = (m[l.productoId] || 0) + l.cantidad;
    return m;
  }, [lineas]);

  function agregar(linea) {
    setLineas((actual) => {
      const clave = `${linea.productoId}-${linea.talla}-${linea.precio}`;
      const existe = actual.find((l) => l.clave === clave);
      if (existe) return actual.map((l) => (l.clave === clave ? { ...l, cantidad: l.cantidad + linea.cantidad } : l));
      return [...actual, { ...linea, clave }];
    });
    setElegido(null);
  }

  function cambiarLinea(clave, cambios) {
    setLineas((actual) =>
      actual.map((l) => (l.clave === clave ? { ...l, ...cambios } : l)).filter((l) => l.cantidad > 0)
    );
  }

  async function registrar() {
    setError("");
    // Cliente obligatorio: nombre, teléfono y ciudad de entrega
    if (!cliente.nombre.trim()) return setError("Escribe el nombre del cliente.");
    if (cliente.telefono.replace(/\D/g, "").length < 7) return setError("Escribe el teléfono del cliente.");
    if (!ciudadFinal(cliente)) return setError("Elige la ciudad de entrega.");
    const pct = comision.activa ? aNumero(comision.pct) : null;
    if (comision.activa && (pct === null || pct <= 0 || pct > 100)) return setError("La comisión debe ser un porcentaje entre 1 y 100.");
    if (comision.activa && !comision.para) return setError("Elige a quién va la comisión.");
    if (duenoCliente && miNombre && duenoCliente !== miNombre && !(comision.activa && comision.para === duenoCliente)) {
      const seguir = confirm(
        `${cliente.nombre.trim()} es cliente de ${duenoCliente}.\n\n¿Registrar igual la venta a tu nombre, sin comisión para ${duenoCliente}?`
      );
      if (!seguir) return;
    }
    setGuardando(true);
    const supabase = obtenerClienteNavegador();
    const base = {
      p_items: lineas.map((l) => ({ productoId: l.productoId, talla: l.talla, cantidad: l.cantidad, precio: l.precio })),
      p_metodo_pago: metodo,
      p_cliente_nombre: cliente.nombre.trim(),
      p_cliente_telefono: cliente.telefono.trim(),
      p_notas: null,
      p_entrega: entrega,
      p_cobrado: cobrado,
      p_ciudad: ciudadFinal(cliente),
      p_provincia: CIUDADES.find((c) => c.ciudad === cliente.ciudad)?.provincia || null,
      p_comision_pct: pct,
      p_comision_para: comision.activa ? comision.para : null,
    };
    const { data, error } = await supabase.rpc("registrar_venta_tienda", base);
    setGuardando(false);
    if (error) {
      setError(error.message || "No se pudo registrar la venta.");
      return;
    }
    setExito({ ...data, metodo, estado: data?.estado || "entregado" });
    setCobrando(false);
    setLineas([]);
    setCliente(CLIENTE_VACIO);
    setComision((c) => ({ ...c, activa: false }));
    lanzarConfeti();
    if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
    cargar();
    refrescarTienda();
  }

  function nuevaVenta() {
    setExito(null);
    setMetodo("efectivo");
    setEntrega("personal");
    setCobrado(true);
    setBusqueda("");
  }

  function elegirCategoria(id) {
    setCategoria(id);
    setSubcategoria(null);
    setBusqueda("");
  }

  const panelCobro = (
    <PanelCobro
      lineas={lineas}
      cambiarLinea={cambiarLinea}
      metodo={metodo}
      setMetodo={setMetodo}
      entrega={entrega}
      setEntrega={setEntrega}
      cobrado={cobrado}
      setCobrado={setCobrado}
      cliente={cliente}
      setCliente={setCliente}
      comision={comision}
      setComision={setComision}
      equipo={equipo}
      miNombre={miNombre}
      duenoCliente={duenoCliente}
      error={error}
      guardando={guardando}
      total={total}
      onRegistrar={registrar}
      reparto={
        esAdminTotal
          ? (() => {
              const sinCosto = lineas.some((l) => costos[l.productoId] === undefined);
              const costo = lineas.reduce((s, l) => s + (costos[l.productoId] || 0) * l.cantidad, 0);
              // Aporte según la categoría (chaquetas y sacos $10; el resto, el general)
              const aporteDe = (productoId) => {
                const cat = categorias.find((c) => c.id === productos.find((p) => p.id === productoId)?.categoria_id);
                const padre = cat?.parent_id ? categorias.find((c) => c.id === cat.parent_id) : null;
                const valor = cat?.aporte ?? padre?.aporte;
                return valor === null || valor === undefined ? aporteUnit : Number(valor);
              };
              const aporte = lineas.reduce((s, l) => s + aporteDe(l.productoId) * l.cantidad, 0);
              return { sinCosto, costo, aporte, ganancia: total - costo - aporte };
            })()
          : null
      }
      esAdminTotal={esAdminTotal}
    />
  );

  return (
    <div className="-mx-4 -my-8 min-h-[calc(100vh-7rem)] bg-hueso px-4 pb-32 pt-4 lg:pb-10">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6">
        <div className="min-w-0">
          {/* Encabezado, buscador y categorías */}
          <div className="sticky top-[6.5rem] z-10 -mx-4 space-y-2.5 bg-hueso/95 px-4 pb-3 pt-1 backdrop-blur">
            <div className="flex items-center justify-between">
              <h1 className="font-serif text-2xl">Nueva venta</h1>
              <Link href="/admin/pedidos" className="text-xs underline underline-offset-4">Ver ventas</Link>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOrden(ORDENES[(ORDENES.findIndex((o) => o.clave === orden) + 1) % ORDENES.length].clave)}
                className="flex shrink-0 items-center gap-1 rounded-xl bg-marino px-3 text-xs font-semibold text-white"
                title="Cambiar orden"
              >
                ⇅ <span className="hidden sm:inline">{ORDENES.find((o) => o.clave === orden).texto}</span>
              </button>
              <input
                ref={buscador}
                type="search"
                inputMode="search"
                className="campo py-3 text-base"
                placeholder="Buscar por nombre o código..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
              />
            </div>

            {!busqueda && (
              <>
                <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]">
                  <Chip activo={!categoria} onClick={() => elegirCategoria(null)}>Todas</Chip>
                  {principales.map((c) => (
                    <Chip key={c.id} activo={categoria === c.id} onClick={() => elegirCategoria(c.id)}>
                      {c.nombre}
                      {conteoPorCategoria[c.id] ? <span className="ml-1 opacity-50">{conteoPorCategoria[c.id]}</span> : null}
                    </Chip>
                  ))}
                </div>
                {hijas.length > 0 && (
                  <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]">
                    <SubChip activo={!subcategoria} onClick={() => setSubcategoria(null)}>Todas</SubChip>
                    {hijas.map((h) => (
                      <SubChip key={h.id} activo={subcategoria === h.id} onClick={() => setSubcategoria(h.id)}>
                        {h.nombre}
                        {conteoPorCategoria[h.id] ? <span className="ml-1 opacity-60">{conteoPorCategoria[h.id]}</span> : null}
                      </SubChip>
                    ))}
                  </div>
                )}
              </>
            )}
            <label className="flex items-center gap-2 text-xs text-marino/70">
              <input type="checkbox" className="h-4 w-4 accent-ocre" checked={soloConStock} onChange={(e) => setSoloConStock(e.target.checked)} />
              Solo con stock · {resultados.length} {resultados.length === 1 ? "prenda" : "prendas"}
            </label>
          </div>

          {/* Cuadrícula de productos */}
          {cargando ? (
            <p className="mt-6 text-center text-sm text-marino/60">Cargando productos...</p>
          ) : resultados.length === 0 ? (
            <p className="py-10 text-center text-sm text-marino/60">
              {busqueda ? `Sin resultados para “${busqueda}”.` : "No hay prendas con stock en esta categoría."}
            </p>
          ) : (
            <ul className="mt-1 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {resultados.map((p) => (
                <li key={p.id}>
                  <TarjetaVenta producto={p} enCarrito={enCarrito[p.id]} onElegir={() => setElegido(p)} />
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Panel de cobro (compu) */}
        <aside className="hidden lg:block">
          <div className="sticky top-[7.5rem] max-h-[calc(100vh-8.5rem)] overflow-y-auto rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="font-serif text-2xl">Venta actual</h2>
            {lineas.length === 0 ? (
              <div className="py-10 text-center text-sm text-marino/50">
                <img src="/marca/grifo-negro.webp" alt="" className="mx-auto mb-3 h-12 w-auto opacity-15" />
                Toca una prenda para agregarla.
              </div>
            ) : (
              panelCobro
            )}
          </div>
        </aside>
      </div>

      {/* Barra inferior con el total (celular) */}
      {lineas.length > 0 && !cobrando && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-marino/10 bg-white p-3 shadow-[0_-10px_30px_-15px_rgba(31,42,68,0.4)] lg:hidden">
          <button type="button" onClick={() => setCobrando(true)} className="btn-ocre w-full justify-between py-4 text-base">
            <span>{prendas} {prendas === 1 ? "prenda" : "prendas"}</span>
            <span>Cobrar {formatearPrecio(total)} →</span>
          </button>
        </div>
      )}

      {/* Hoja: elegir talla, cantidad y precio */}
      {elegido && <HojaAgregar producto={elegido} onCerrar={() => setElegido(null)} onAgregar={agregar} precioFijo={!esAdminTotal} />}

      {/* Hoja: cobrar (celular) */}
      {cobrando && (
        <Hoja onCerrar={() => setCobrando(false)} titulo="Cobrar venta">
          {panelCobro}
        </Hoja>
      )}

      {/* Éxito */}
      {exito && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-marino/90 p-6 text-center text-hueso">
          <div className="exito-entrada">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-ocre text-4xl text-white">✓</div>
            <p className="mt-6 etiqueta text-ocre">¡Venta registrada!</p>
            <p className="mt-2 font-serif text-6xl">{formatearPrecio(exito.total)}</p>
            <p className="mt-3 text-sm text-hueso/70">
              Venta #{exito.numero} · {METODOS.find((m) => m.valor === exito.metodo)?.texto} · {exito.vendedor}
              {exito.comision_para && ` · comisión ${exito.comision ? formatearPrecio(exito.comision) : ""} para ${exito.comision_para}`}
            </p>
            <p className={`mx-auto mt-3 inline-block rounded-full px-3 py-1 text-xs font-semibold ${exito.estado === "por_cobrar" ? "bg-ocre text-white" : "bg-hueso/15"}`}>
              {ESTADO_VENTA[exito.estado] || ESTADO_VENTA.entregado}
            </p>
            <button type="button" onClick={nuevaVenta} className="btn-ocre mt-8 px-10 py-4 text-base">Nueva venta</button>
            <Link href={`/admin/pedidos/${exito.id}`} className="mt-4 block text-xs text-hueso/60 underline">Ver detalle</Link>
          </div>
        </div>
      )}
    </div>
  );
}

function Chip({ activo, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-lg border px-3.5 py-1.5 text-xs font-medium transition ${
        activo ? "border-ocre bg-ocre text-white" : "border-marino/15 bg-white hover:border-marino/40"
      }`}
    >
      {children}
    </button>
  );
}

function SubChip({ activo, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-full px-3 py-1 text-[11px] transition ${activo ? "bg-marino text-white" : "bg-hueso-oscuro text-marino"}`}
    >
      {children}
    </button>
  );
}

function TarjetaVenta({ producto: p, enCarrito, onElegir }) {
  const stock = stockTotal(p.tallas);
  const agotado = stock === 0;
  const insignia = agotado
    ? "bg-red-100 text-red-700"
    : stock <= 2
      ? "bg-amber-100 text-amber-800"
      : "bg-green-100 text-green-800";
  return (
    <button
      type="button"
      disabled={agotado}
      onClick={onElegir}
      className="relative flex h-full w-full flex-col items-center rounded-2xl border border-marino/10 bg-white p-2.5 text-center transition hover:border-ocre hover:shadow-md active:scale-[0.98] disabled:opacity-50 disabled:hover:border-marino/10 disabled:hover:shadow-none"
    >
      {enCarrito && (
        <span className="absolute right-2 top-2 z-[1] flex h-6 min-w-6 items-center justify-center rounded-full bg-ocre px-1.5 text-[11px] font-bold text-white">
          {enCarrito}
        </span>
      )}
      <div className="aspect-square w-full overflow-hidden rounded-xl bg-hueso">
        {p.imagenes?.[0] ? (
          <img src={p.imagenes[0]} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center">
            <img src="/marca/grifo-negro.webp" alt="" className="h-1/2 w-auto opacity-10" />
          </div>
        )}
      </div>
      <p className="mt-2 text-base font-semibold">{formatearPrecio(p.precio)}</p>
      <p className="line-clamp-2 min-h-[2.5em] text-xs leading-tight text-marino/80">{p.nombre}</p>
      <span className={`mt-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${insignia}`}>
        {agotado ? "Agotado" : `${stock} disponibles`}
      </span>
    </button>
  );
}

function PanelCobro({ lineas, cambiarLinea, metodo, setMetodo, entrega, setEntrega, cobrado, setCobrado, cliente, setCliente, comision, setComision, equipo, miNombre, duenoCliente, error, guardando, total, onRegistrar, reparto, esAdminTotal }) {
  const pctComision = comision.activa ? aNumero(comision.pct) || 0 : 0;
  const montoComision = reparto && !reparto.sinCosto ? Math.round(Math.max(reparto.ganancia, 0) * pctComision) / 100 : null;
  return (
    <div>
      <ul className="divide-y divide-marino/10">
        {lineas.map((l) => (
          <li key={l.clave} className="flex items-center gap-2 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{l.nombre}</p>
              <p className="text-xs text-marino/60">Talla {l.talla}</p>
            </div>
            <div className="flex items-center rounded-full border border-marino/20">
              <button type="button" className="h-8 w-8 text-lg" onClick={() => cambiarLinea(l.clave, { cantidad: l.cantidad - 1 })} aria-label="Restar">−</button>
              <span className="w-5 text-center text-sm font-semibold">{l.cantidad}</span>
              <button
                type="button"
                className="h-8 w-8 text-lg disabled:opacity-30"
                disabled={l.cantidad >= l.stock}
                onClick={() => cambiarLinea(l.clave, { cantidad: l.cantidad + 1 })}
                aria-label="Sumar"
              >
                +
              </button>
            </div>
            <label className="flex items-center text-sm">
              $
              <input
                key={`${l.clave}-${l.precio}`}
                className={`campo ml-1 w-[4.5rem] px-2 py-1.5 text-right ${esAdminTotal ? "" : "bg-hueso/60"}`}
                inputMode="decimal"
                readOnly={!esAdminTotal}
                defaultValue={l.precio.toFixed(2)}
                onBlur={(e) => {
                  const n = aNumero(e.target.value);
                  if (n !== null && n >= 0) cambiarLinea(l.clave, { precio: n });
                }}
              />
            </label>
          </li>
        ))}
      </ul>

      <p className="etiqueta mb-2 mt-5">Entrega</p>
      <div className="grid grid-cols-3 gap-2">
        {ENTREGAS.map((m) => (
          <button
            key={m.valor}
            type="button"
            onClick={() => setEntrega(m.valor)}
            className={`flex flex-col items-center gap-1 rounded-xl border-2 py-3 text-xs font-semibold transition ${
              entrega === m.valor ? "border-marino bg-marino text-white" : "border-marino/15 bg-white"
            }`}
          >
            <span className="text-xl">{m.icono}</span>
            {m.texto}
          </button>
        ))}
      </div>

      <p className="etiqueta mb-2 mt-5">¿Ya pagó?</p>
      <div className="grid grid-cols-2 gap-2">
        {[
          { valor: true, texto: "Sí, cobrada" },
          { valor: false, texto: "Por cobrar" },
        ].map((o) => (
          <button
            key={o.texto}
            type="button"
            onClick={() => setCobrado(o.valor)}
            className={`rounded-xl border-2 py-2.5 text-xs font-semibold transition ${
              cobrado === o.valor ? (o.valor ? "border-marino bg-marino text-white" : "border-ocre bg-ocre text-white") : "border-marino/15 bg-white"
            }`}
          >
            {o.texto}
          </button>
        ))}
      </div>
      {!cobrado && (
        <p className="mt-2 text-[11px] text-marino/60">
          La prenda se descuenta del stock. Cuando te paguen, cámbiala a “Pagado” o “Entregado” en Pedidos.
        </p>
      )}

      <p className="etiqueta mb-2 mt-5">{cobrado ? "Método de pago" : "¿Cómo va a pagar?"}</p>
      <div className="grid grid-cols-3 gap-2">
        {METODOS.map((m) => (
          <button
            key={m.valor}
            type="button"
            onClick={() => setMetodo(m.valor)}
            className={`flex flex-col items-center gap-1 rounded-xl border-2 py-3 text-xs font-semibold transition ${
              metodo === m.valor ? "border-marino bg-marino text-white" : "border-marino/15 bg-white"
            }`}
          >
            <span className="text-xl">{m.icono}</span>
            {m.texto}
          </button>
        ))}
      </div>

      <ClienteVenta cliente={cliente} setCliente={setCliente} conHistorial={esAdminTotal} />
      {duenoCliente && miNombre && (
        duenoCliente === miNombre ? (
          <p className="mt-2 text-[11px] text-green-800">✓ Es tu cliente.</p>
        ) : (
          <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="font-semibold">⚠️ Este cliente es de {duenoCliente}.</p>
            <p className="mt-0.5">Para no cruzar ventas, coordina con {duenoCliente} o dale su comisión.</p>
            {equipo.includes(duenoCliente) && !(comision.activa && comision.para === duenoCliente) && (
              <button
                type="button"
                onClick={() => setComision((c) => ({ ...c, activa: true, para: duenoCliente }))}
                className="mt-2 rounded-full bg-amber-600 px-3 py-1.5 font-semibold text-white"
              >
                Poner comisión para {duenoCliente}
              </button>
            )}
          </div>
        )
      )}

      {/* Comisión: parte de la ganancia de quien vende para otra persona del equipo */}
      {equipo.length > 0 && (
        <div className="mt-4 rounded-xl bg-hueso p-3 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              className="h-4 w-4 accent-ocre"
              checked={comision.activa}
              onChange={(e) => setComision((c) => ({ ...c, activa: e.target.checked, para: c.para || equipo[0] }))}
            />
            Comisión para otra persona del equipo
          </label>
          {comision.activa && (
            <div className="mt-3 grid grid-cols-[1fr_7rem] gap-2">
              <select className="campo" value={comision.para} onChange={(e) => setComision((c) => ({ ...c, para: e.target.value }))}>
                {equipo.map((x) => (
                  <option key={x} value={x}>{x}</option>
                ))}
              </select>
              <label className="flex items-center gap-1">
                <input
                  className="campo text-right"
                  inputMode="decimal"
                  value={comision.pct}
                  onChange={(e) => setComision((c) => ({ ...c, pct: e.target.value }))}
                />
                %
              </label>
              <p className="col-span-2 text-[11px] text-marino/60">
                Es un % de la ganancia de {miNombre || "quien vende"} (venta − costo − aporte a Brunel). Se le resta a {miNombre || "quien vende"} y se le suma a {comision.para}.
              </p>
            </div>
          )}
        </div>
      )}

      {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="mt-5 flex items-baseline justify-between border-t border-marino/10 pt-4">
        <span className="text-sm">Total</span>
        <span className="font-serif text-3xl">{formatearPrecio(total)}</span>
      </div>
      {reparto && lineas.length > 0 && (
        <div className="mt-3 rounded-xl bg-hueso p-3 text-xs">
          {reparto.sinCosto ? (
            <p className="text-marino/60">Hay prendas sin costo registrado; no se puede calcular la ganancia.</p>
          ) : (
            <>
              <div className="flex justify-between"><span>Costo para Brunel</span><span>{formatearPrecio(reparto.costo)}</span></div>
              <div className="flex justify-between">
                <span>Aporte a Brunel</span>
                <span>{formatearPrecio(reparto.aporte)}</span>
              </div>
              {montoComision > 0 && (
                <div className="flex justify-between">
                  <span>Comisión para {comision.para} ({pctComision}%)</span>
                  <span>{formatearPrecio(montoComision)}</span>
                </div>
              )}
              <div className={`mt-1 flex justify-between border-t border-marino/10 pt-1 text-sm font-semibold ${reparto.ganancia < 0 ? "text-red-700" : ""}`}>
                <span>Tu ganancia</span><span>{formatearPrecio(reparto.ganancia - (montoComision || 0))}</span>
              </div>
            </>
          )}
        </div>
      )}
      <button type="button" onClick={onRegistrar} disabled={guardando || lineas.length === 0} className="btn-ocre mt-4 w-full py-4 text-base">
        {guardando ? "Registrando..." : "Registrar venta"}
      </button>
    </div>
  );
}

// Cliente de la venta: busca clientes anteriores (Treinta, web y tienda) y muestra qué compraron
function ClienteVenta({ cliente, setCliente, conHistorial }) {
  const [sugerencias, setSugerencias] = useState([]);
  const [historial, setHistorial] = useState(null);

  // Al terminar una venta el cliente se limpia: también su historial
  useEffect(() => {
    if (!cliente.nombre) setHistorial(null);
  }, [cliente.nombre]);

  useEffect(() => {
    if (!conHistorial || cliente.nombre.trim().length < 2 || historial) {
      setSugerencias([]);
      return;
    }
    const t = setTimeout(async () => {
      const { data } = await obtenerClienteNavegador().rpc("buscar_clientes", { p_texto: cliente.nombre });
      setSugerencias(data || []);
    }, 300);
    return () => clearTimeout(t);
  }, [cliente.nombre, conHistorial, historial]);

  async function elegir(c) {
    setCliente({ ...cliente, nombre: c.nombre, telefono: c.telefono || cliente.telefono });
    setSugerencias([]);
    const { data } = await obtenerClienteNavegador().rpc("historial_cliente", { p_nombre: c.nombre });
    setHistorial({ ...c, compras: data || [] });
  }

  return (
    <div className="mt-4 rounded-xl bg-hueso p-3 text-sm">
      <p className="font-medium">
        Cliente <span className="text-xs font-normal text-marino/60">(obligatorio)</span>
      </p>
      {(
        <div className="mt-3 grid gap-2">
          <div className="relative">
            <input
              className="campo"
              placeholder={conHistorial ? "Nombre (busca clientes anteriores)" : "Nombre"}
              value={cliente.nombre}
              onChange={(e) => {
                setHistorial(null);
                setCliente({ ...cliente, nombre: e.target.value });
              }}
            />
            {sugerencias.length > 0 && (
              <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-56 overflow-y-auto rounded-xl border border-marino/10 bg-white shadow-lg">
                {sugerencias.map((c) => (
                  <li key={c.nombre}>
                    <button type="button" onClick={() => elegir(c)} className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-hueso">
                      <span>{c.nombre}</span>
                      <span className="text-xs text-marino/50">{c.compras} compras · {formatearPrecio(c.total)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <input className="campo" placeholder="Teléfono" inputMode="tel" value={cliente.telefono} onChange={(e) => setCliente({ ...cliente, telefono: e.target.value })} />
          <select className="campo" value={cliente.ciudad} onChange={(e) => setCliente({ ...cliente, ciudad: e.target.value })}>
            <option value="">Ciudad de entrega</option>
            {CIUDADES.map((c) => (
              <option key={c.ciudad} value={c.ciudad}>
                {c.ciudad}
                {c.provincia && c.ciudad !== c.provincia ? ` (${c.provincia})` : ""}
              </option>
            ))}
          </select>
          {cliente.ciudad === "Otra ciudad" && (
            <input className="campo" placeholder="¿Qué ciudad?" value={cliente.otraCiudad} onChange={(e) => setCliente({ ...cliente, otraCiudad: e.target.value })} />
          )}

          {historial && (
            <div className="rounded-lg bg-white p-3">
              <p className="text-xs font-semibold">
                {historial.compras.length} compras · {formatearPrecio(historial.total)} en total
              </p>
              <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto text-xs">
                {historial.compras.map((c, i) => (
                  <li key={i} className="border-t border-marino/5 pt-2 first:border-0 first:pt-0">
                    <div className="flex justify-between gap-2 font-medium">
                      <span>{new Date(`${c.fecha}T12:00:00`).toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "2-digit" })} · {c.origen}</span>
                      <span>{formatearPrecio(c.valor)}</span>
                    </div>
                    <p className="text-marino/60">{c.detalle}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Hoja({ titulo, onCerrar, children }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-marino/50" onClick={onCerrar} />
      <div className="hoja-entrada relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 sm:rounded-3xl">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-marino/15 sm:hidden" />
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-serif text-2xl">{titulo}</h2>
          <button type="button" onClick={onCerrar} className="p-1 text-2xl leading-none text-marino/50" aria-label="Cerrar">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function HojaAgregar({ producto, onCerrar, onAgregar, precioFijo = false }) {
  const tallas = ordenarTallas(producto.tallas || []);
  const [talla, setTalla] = useState(tallas.find((t) => t.stock > 0)?.talla || null);
  const [cantidad, setCantidad] = useState(1);
  const [precio, setPrecio] = useState(Number(producto.precio).toFixed(2));
  const stock = tallas.find((t) => t.talla === talla)?.stock || 0;
  const precioNum = aNumero(precio);

  return (
    <Hoja titulo={producto.nombre} onCerrar={onCerrar}>
      <p className="-mt-2 mb-4 text-xs text-marino/50">{producto.sku}</p>

      <p className="etiqueta mb-2">Talla</p>
      <div className="flex flex-wrap gap-2">
        {tallas.map((t) => (
          <button
            key={t.talla}
            type="button"
            disabled={t.stock <= 0}
            onClick={() => {
              setTalla(t.talla);
              setCantidad(1);
            }}
            className={`flex h-14 min-w-14 flex-col items-center justify-center rounded-xl border-2 px-3 text-sm font-semibold transition disabled:opacity-30 ${
              talla === t.talla ? "border-marino bg-marino text-white" : "border-marino/15"
            }`}
          >
            {t.talla}
            <span className="text-[10px] font-normal opacity-70">{t.stock} disp.</span>
          </button>
        ))}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-4">
        <div>
          <p className="etiqueta mb-2">Cantidad</p>
          <div className="flex items-center justify-between rounded-xl border border-marino/20">
            <button type="button" className="h-12 w-12 text-xl" onClick={() => setCantidad((c) => Math.max(1, c - 1))} aria-label="Restar">−</button>
            <span className="text-lg font-semibold">{cantidad}</span>
            <button type="button" className="h-12 w-12 text-xl disabled:opacity-30" disabled={cantidad >= stock} onClick={() => setCantidad((c) => c + 1)} aria-label="Sumar">+</button>
          </div>
        </div>
        <label>
          <span className="etiqueta mb-2 block">Precio unitario</span>
          <span className="flex items-center rounded-xl border border-marino/20 px-3">
            $
            <input
              className="h-12 w-full bg-transparent pl-1 text-lg font-semibold outline-none"
              inputMode="decimal"
              value={precio}
              readOnly={precioFijo}
              onChange={(e) => setPrecio(e.target.value)}
            />
          </span>
        </label>
      </div>

      <button
        type="button"
        disabled={!talla || stock < cantidad || precioNum === null || precioNum < 0}
        onClick={() =>
          onAgregar({ productoId: producto.id, nombre: producto.nombre, talla, cantidad, precio: precioNum, stock })
        }
        className="btn-marino mt-6 w-full py-4 text-base"
      >
        Agregar · {formatearPrecio((precioNum || 0) * cantidad)}
      </button>
    </Hoja>
  );
}
