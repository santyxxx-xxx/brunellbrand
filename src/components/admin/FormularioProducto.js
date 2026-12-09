"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { obtenerClienteNavegador } from "@/lib/supabase/cliente";
import { borrarFotos, refrescarTienda, subirFoto } from "@/lib/admin";
import { aNumero, crearSlug, formatearPrecio, slugProducto } from "@/lib/utilidades";
import { TALLAS } from "@/config/tienda";

const VACIO = {
  sku: "",
  nombre: "",
  nombre_interno: "",
  opcion: "",
  marca: "Polo Ralph Lauren",
  descripcion: "",
  precio: "",
  precio_anterior: "",
  categoria_id: "",
  destacado: false,
  activo: true,
  imagenes: [],
};

// Código automático con el mismo formato del inventario: BR- + 5 letras/números (sin I ni O para no confundir)
function generarSku() {
  const letras = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const azar = crypto.getRandomValues(new Uint32Array(5));
  return "BR-" + Array.from(azar, (n) => letras[n % letras.length]).join("");
}

// Formulario para crear (sin productoId) o editar (con productoId) un producto
export default function FormularioProducto({ productoId }) {
  const router = useRouter();
  const esEdicion = Boolean(productoId);

  const [datos, setDatos] = useState(VACIO);

  // Producto nuevo: el código se crea solo
  useEffect(() => {
    if (!esEdicion) setDatos((d) => (d.sku ? d : { ...d, sku: generarSku() }));
  }, [esEdicion]);
  const [stock, setStock] = useState(Object.fromEntries(TALLAS.map((t) => [t, 0])));
  const [categorias, setCategorias] = useState([]);
  const [fotosQuitadas, setFotosQuitadas] = useState([]);
  const [subiendo, setSubiendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [cargando, setCargando] = useState(esEdicion);
  const [error, setError] = useState("");
  const [esAdminTotal, setEsAdminTotal] = useState(false);
  const [costo, setCosto] = useState("");
  const [reposicion, setReposicion] = useState("");

  useEffect(() => {
    const supabase = obtenerClienteNavegador();
    (async () => {
      let { data: cats, error: errCats } = await supabase.from("categorias").select("id, nombre, parent_id").order("orden");
      if (errCats) ({ data: cats } = await supabase.from("categorias").select("id, nombre").order("orden"));
      setCategorias(cats || []);

      // El costo solo lo ve y edita el rol admin
      const { data: rol } = await supabase.rpc("mi_rol");
      const admin = rol?.rol === "admin";
      setEsAdminTotal(admin);
      if (admin && esEdicion) {
        let { data: c, error: errC } = await supabase
          .from("productos_costos")
          .select("costo, costo_reposicion")
          .eq("producto_id", productoId)
          .maybeSingle();
        if (errC) ({ data: c } = await supabase.from("productos_costos").select("costo").eq("producto_id", productoId).maybeSingle());
        if (c) {
          setCosto(String(c.costo));
          if (c.costo_reposicion !== null && c.costo_reposicion !== undefined) setReposicion(String(c.costo_reposicion));
        }
      }

      if (esEdicion) {
        const { data, error } = await supabase
          .from("productos")
          .select("*, tallas:producto_tallas(talla, stock)")
          .eq("id", productoId)
          .maybeSingle();
        if (error || !data) {
          setError("No se encontró el producto.");
        } else {
          setDatos({
            sku: data.sku,
            nombre: data.nombre,
            nombre_interno: data.nombre_interno || "",
            opcion: data.opcion || "",
            marca: data.marca || "",
            descripcion: data.descripcion || "",
            precio: data.precio ?? "",
            precio_anterior: data.precio_anterior ?? "",
            categoria_id: data.categoria_id ?? "",
            destacado: data.destacado,
            activo: data.activo,
            imagenes: data.imagenes || [],
          });
          const s = Object.fromEntries(TALLAS.map((t) => [t, 0]));
          (data.tallas || []).forEach((t) => (s[t.talla] = t.stock));
          setStock(s);
        }
        setCargando(false);
      }
    })();
  }, [esEdicion, productoId]);

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
  }

  async function agregarFotos(e) {
    const archivos = Array.from(e.target.files || []);
    e.target.value = "";
    if (!archivos.length) return;
    setError("");
    setSubiendo(true);
    try {
      const carpeta = crearSlug(datos.sku) || "sin-codigo";
      const urls = [];
      for (const archivo of archivos) {
        urls.push(await subirFoto(archivo, carpeta));
      }
      setDatos((d) => ({ ...d, imagenes: [...d.imagenes, ...urls] }));
    } catch (err) {
      setError(err.message);
    }
    setSubiendo(false);
  }

  function quitarFoto(url) {
    setDatos((d) => ({ ...d, imagenes: d.imagenes.filter((u) => u !== url) }));
    setFotosQuitadas((f) => [...f, url]);
  }

  function hacerPortada(indice) {
    setDatos((d) => {
      const imagenes = [...d.imagenes];
      const [foto] = imagenes.splice(indice, 1);
      return { ...d, imagenes: [foto, ...imagenes] };
    });
  }

  async function guardar(e) {
    e.preventDefault();
    setError("");

    const precio = aNumero(datos.precio);
    if (!datos.nombre.trim() || !datos.sku.trim()) return setError("El nombre de la web y el código son obligatorios.");
    if (precio === null || precio < 0) return setError("Ingresa un precio válido.");

    setGuardando(true);
    const supabase = obtenerClienteNavegador();
    const registro = {
      sku: datos.sku.trim(),
      nombre: datos.nombre.trim(),
      slug: slugProducto(`${datos.nombre} ${datos.opcion}`, datos.sku),
      descripcion: datos.descripcion.trim() || null,
      precio,
      precio_anterior: aNumero(datos.precio_anterior),
      categoria_id: datos.categoria_id ? Number(datos.categoria_id) : null,
      destacado: datos.destacado,
      activo: datos.activo,
      imagenes: datos.imagenes,
    };

    // Nombre del panel y modelo de la web: mismo nombre en la web = se muestran juntas (Oxford / Casual)
    const extra = {
      nombre_interno: datos.nombre_interno.trim() || datos.nombre.trim(),
      opcion: datos.opcion || null,
      grupo: crearSlug(`${datos.nombre} ${datos.marca}`),
    };
    const conMarca = { ...extra, marca: datos.marca.trim() || null };
    const enviar = (fila) =>
      esEdicion
        ? supabase.from("productos").update(fila).eq("id", productoId).select("id").single()
        : supabase.from("productos").insert(fila).select("id").single();
    let respuesta = await enviar({ ...registro, ...conMarca });
    // Si por casualidad el código ya existe, se crea otro y se intenta de nuevo
    if (!esEdicion && respuesta.error && /duplicate|unique|sku/i.test(respuesta.error.message || "")) {
      registro.sku = generarSku();
      registro.slug = slugProducto(`${datos.nombre} ${datos.opcion}`, registro.sku);
      setDatos((d) => ({ ...d, sku: registro.sku }));
      respuesta = await enviar({ ...registro, ...conMarca });
    }
    // Si aún no se ejecutó fase7.sql (marca) o fase5.sql
    if (respuesta.error && /marca/.test(respuesta.error.message || "")) respuesta = await enviar({ ...registro, ...extra });
    if (respuesta.error && /nombre_interno|grupo|opcion/.test(respuesta.error.message || "")) respuesta = await enviar(registro);

    if (respuesta.error) {
      setGuardando(false);
      const duplicado = respuesta.error.code === "23505";
      return setError(duplicado ? "Ya existe un producto con ese código o nombre." : respuesta.error.message);
    }

    const id = respuesta.data.id;
    const filasStock = TALLAS.map((t) => ({
      producto_id: id,
      talla: t,
      stock: Math.max(0, parseInt(stock[t], 10) || 0),
    }));
    const { error: errorStock } = await supabase
      .from("producto_tallas")
      .upsert(filasStock, { onConflict: "producto_id,talla" });

    if (errorStock) {
      setGuardando(false);
      return setError(`Producto guardado, pero falló el stock: ${errorStock.message}`);
    }

    if (esAdminTotal) {
      const valorCosto = aNumero(costo);
      const r =
        valorCosto === null
          ? await supabase.from("productos_costos").delete().eq("producto_id", id)
          : await supabase.from("productos_costos").upsert({
              producto_id: id,
              costo: valorCosto,
              costo_reposicion: aNumero(reposicion),
            });
      if (r.error) {
        setGuardando(false);
        return setError(`Producto guardado, pero falló el costo: ${r.error.message}`);
      }
    }

    if (fotosQuitadas.length) await borrarFotos(fotosQuitadas);
    await refrescarTienda();
    router.push("/admin");
    router.refresh();
  }

  if (cargando) return <p className="text-sm text-marino/60">Cargando producto...</p>;

  return (
    <form onSubmit={guardar} className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-serif text-3xl">{esEdicion ? "Editar producto" : "Nuevo producto"}</h1>
        <Link href="/admin" className="text-sm underline underline-offset-4">Volver</Link>
      </div>

      <section className="grid gap-4 rounded-xl bg-white p-5 sm:grid-cols-2">
        <Campo etiqueta="Nombre en el panel" ayuda="Solo lo ve el equipo: proveedor, apodos, lo que les sirva. Vacío = igual al de la web.">
          <input className="campo border-dashed" value={datos.nombre_interno} onChange={(e) => cambiar("nombre_interno", e.target.value)} placeholder="Camisa oxford susy blanca" />
        </Campo>
        <Campo etiqueta="Nombre en la web *" ayuda="Lo que ve el cliente. Prendas con el mismo nombre se muestran juntas y el cliente elige el estilo.">
          <input className="campo" value={datos.nombre} onChange={(e) => cambiar("nombre", e.target.value)} placeholder="Camisa blanca" required />
        </Campo>
        <Campo etiqueta="Marca" ayuda="En la web va al final del nombre: “Camisa blanca Polo Ralph Lauren”.">
          <input className="campo" list="marcas" value={datos.marca} onChange={(e) => cambiar("marca", e.target.value)} placeholder="Ralph Lauren" />
          <datalist id="marcas">
            {["Polo Ralph Lauren", "Lacoste", "Boss", "Tommy Hilfiger", "Calvin Klein"].map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </Campo>
        <Campo etiqueta="Estilo" ayuda="Para camisas que vienen en Oxford y en Casual.">
          <select className="campo" value={datos.opcion} onChange={(e) => cambiar("opcion", e.target.value)}>
            <option value="">Ninguno</option>
            <option value="Oxford">Oxford</option>
            <option value="Casual">Casual</option>
          </select>
        </Campo>
        <Campo etiqueta="Código" ayuda="Se crea solo. No hace falta tocarlo.">
          <input className="campo bg-hueso/60 text-marino/70" value={datos.sku} readOnly tabIndex={-1} />
        </Campo>
        <Campo etiqueta="Precio (USD) *">
          <input className="campo" inputMode="decimal" value={datos.precio} onChange={(e) => cambiar("precio", e.target.value)} placeholder="34,90" required />
        </Campo>
        <Campo etiqueta="Precio anterior (opcional)" ayuda="Si es mayor al precio, se muestra como oferta.">
          <input className="campo" inputMode="decimal" value={datos.precio_anterior} onChange={(e) => cambiar("precio_anterior", e.target.value)} placeholder="39,90" />
        </Campo>
        {esAdminTotal && (
          <Campo
            etiqueta="Costo (solo lo ve el admin)"
            ayuda={
              aNumero(costo) !== null && aNumero(datos.precio)
                ? `Margen: ${formatearPrecio(aNumero(datos.precio) - aNumero(costo))} (${Math.round(((aNumero(datos.precio) - aNumero(costo)) / aNumero(datos.precio)) * 100)}%)`
                : "Se usa para calcular la utilidad en el dashboard."
            }
          >
            <input className="campo border-dashed" inputMode="decimal" value={costo} onChange={(e) => setCosto(e.target.value)} placeholder="Ej: 30,00" />
          </Campo>
        )}
        {esAdminTotal && (
          <Campo
            etiqueta="Costo de reposición (solo admin)"
            ayuda="Lo que cuesta hoy volver a comprarla. Vacío = igual al costo. Sirve para saber si la empresa gana o pierde al reponer."
          >
            <input className="campo border-dashed" inputMode="decimal" value={reposicion} onChange={(e) => setReposicion(e.target.value)} placeholder="Igual al costo" />
          </Campo>
        )}
        <Campo etiqueta="Categoría">
          <select className="campo" value={datos.categoria_id} onChange={(e) => cambiar("categoria_id", e.target.value)}>
            <option value="">Sin categoría</option>
            {categorias
              .filter((c) => !c.parent_id)
              .map((p) => {
                const hijos = categorias.filter((c) => c.parent_id === p.id);
                return hijos.length ? (
                  <optgroup key={p.id} label={p.nombre}>
                    <option value={p.id}>{p.nombre} (general)</option>
                    {hijos.map((h) => <option key={h.id} value={h.id}>{h.nombre}</option>)}
                  </optgroup>
                ) : (
                  <option key={p.id} value={p.id}>{p.nombre}</option>
                );
              })}
          </select>
        </Campo>
        <div className="flex flex-col justify-end gap-3 pb-1">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-ocre" checked={datos.destacado} onChange={(e) => cambiar("destacado", e.target.checked)} />
            Mostrar en destacados (inicio)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-ocre" checked={datos.activo} onChange={(e) => cambiar("activo", e.target.checked)} />
            Visible en la tienda
          </label>
        </div>
        <div className="sm:col-span-2">
          <Campo etiqueta="Descripción">
            <textarea className="campo" rows={4} value={datos.descripcion} onChange={(e) => cambiar("descripcion", e.target.value)} placeholder="Tela, corte, cuidados..." />
          </Campo>
        </div>
      </section>

      <section className="rounded-xl bg-white p-5">
        <h2 className="etiqueta mb-3">Stock por talla</h2>
        <div className="space-y-2 sm:max-w-sm">
          {TALLAS.map((t) => {
            const valor = Math.max(0, parseInt(stock[t], 10) || 0);
            const cambiarStock = (n) => setStock((s) => ({ ...s, [t]: Math.max(0, n) }));
            return (
              <div key={t} className="flex items-center gap-3">
                <span className="w-8 text-sm font-semibold">{t}</span>
                <div className="flex flex-1 items-center overflow-hidden rounded-xl border border-marino/20 bg-white">
                  <button
                    type="button"
                    onClick={() => cambiarStock(valor - 1)}
                    disabled={valor === 0}
                    className="h-12 w-14 shrink-0 text-2xl font-semibold text-marino disabled:opacity-25"
                    aria-label={`Quitar uno en talla ${t}`}
                  >
                    −
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    className="h-12 w-full min-w-0 border-x border-marino/10 text-center text-lg font-semibold outline-none"
                    value={stock[t]}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setStock((s) => ({ ...s, [t]: e.target.value.replace(/\D/g, "") }))}
                    onBlur={() => cambiarStock(valor)}
                    aria-label={`Stock talla ${t}`}
                  />
                  <button
                    type="button"
                    onClick={() => cambiarStock(valor + 1)}
                    className="h-12 w-14 shrink-0 text-2xl font-semibold text-marino"
                    aria-label={`Agregar uno en talla ${t}`}
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}
          <p className="pt-1 text-[11px] text-marino/50">Usa − y + para ir de uno en uno, o toca el número para escribirlo.</p>
        </div>
      </section>

      <section className="rounded-xl bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="etiqueta">Fotos</h2>
          <span className="text-xs text-marino/60">La primera es la portada</span>
        </div>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
          {datos.imagenes.map((url, i) => (
            <div key={url} className="relative">
              <div className={`aspect-[3/4] overflow-hidden rounded-lg border-2 ${i === 0 ? "border-ocre" : "border-transparent"}`}>
                <img src={url} alt="" className="h-full w-full object-cover" />
              </div>
              <div className="mt-1 flex justify-between text-[11px]">
                {i === 0 ? (
                  <span className="font-semibold text-ocre">Portada</span>
                ) : (
                  <button type="button" onClick={() => hacerPortada(i)} className="underline">Portada</button>
                )}
                <button type="button" onClick={() => quitarFoto(url)} className="text-red-700 underline">Quitar</button>
              </div>
            </div>
          ))}
          <label className={`flex aspect-[3/4] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-marino/25 text-center text-xs text-marino/60 hover:border-ocre ${subiendo ? "pointer-events-none opacity-50" : ""}`}>
            <span className="text-2xl">+</span>
            {subiendo ? "Subiendo..." : "Agregar fotos"}
            <input type="file" accept="image/*" multiple className="hidden" onChange={agregarFotos} />
          </label>
        </div>
      </section>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="sticky bottom-0 -mx-4 flex gap-3 bg-hueso/95 px-4 py-4 backdrop-blur">
        <button type="submit" disabled={guardando || subiendo} className="btn-ocre flex-1 sm:flex-none">
          {guardando ? "Guardando..." : esEdicion ? "Guardar cambios" : "Crear producto"}
        </button>
        <Link href="/admin" className="btn-borde">Cancelar</Link>
      </div>
    </form>
  );
}

function Campo({ etiqueta, ayuda, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{etiqueta}</span>
      {children}
      {ayuda && <span className="mt-1 block text-xs text-marino/50">{ayuda}</span>}
    </label>
  );
}
