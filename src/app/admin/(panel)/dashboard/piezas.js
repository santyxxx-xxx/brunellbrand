"use client";

// Piezas nuevas del dashboard: comparativos YoY / MoM por categoría, barras por vendedor y Brunel,
// filtros de tiempo por tarjeta y compras de mercadería.
import { useEffect, useMemo, useState } from "react";
import { obtenerClienteNavegador } from "@/lib/supabase/cliente";
import { formatearPrecio } from "@/lib/utilidades";

const n = (v) => Number(v) || 0;
const pct = (a, b) => (n(b) > 0 ? ((n(a) - n(b)) / n(b)) * 100 : null);
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGOS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const mesTexto = (yyyymm, largo = false) => {
  const [a, m] = yyyymm.split("-");
  return largo ? `${MESES_LARGOS[Number(m) - 1]} ${a}` : `${MESES[Number(m) - 1]} ${a.slice(2)}`;
};
const corto = (v) => {
  const x = n(v);
  if (Math.abs(x) >= 1000) return `$${(x / 1000).toFixed(x >= 10000 ? 0 : 1)}k`;
  return `$${Math.round(x)}`;
};
const iso = (d) => d.toISOString().slice(0, 10);

// Colores fijos por categoría (el color sigue a la categoría en todos los gráficos)
const COLORES_CAT = {
  Camisas: "#3B5BA5",
  Chaquetas: "#B07F1F",
  "Sacos de lana": "#7A4FB0",
  Polos: "#C0573A",
  "Buzos medio cierre": "#2F8F83",
  Básicas: "#5E7FC7",
};
const SIN_DETALLE = "Sin detalle por categoría";
const colorCat = (c) => COLORES_CAT[c] || (c === SIN_DETALLE ? "#C9CCD2" : "#8A8F98");
const COLORES_VEND = { Mateo: "#3B5BA5", Santiago: "#B07F1F" };
const colorVend = (v) => COLORES_VEND[v] || "#7A4FB0";

function Cambio({ valor }) {
  if (valor === null || valor === undefined) return <span className="text-marino/40">—</span>;
  return (
    <span className={valor >= 0 ? "text-green-700" : "text-red-700"}>
      {valor >= 0 ? "▲" : "▼"} {Math.abs(valor).toFixed(1)}%
    </span>
  );
}

function Leyenda({ items }) {
  return (
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-marino/70">
      {items.map((i) => (
        <span key={i.texto} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />
          {i.texto}
        </span>
      ))}
    </div>
  );
}

export function Tarjeta({ titulo, accion, children }) {
  return (
    <section className="rounded-2xl bg-white p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif text-xl">{titulo}</h2>
        {accion}
      </div>
      {children}
    </section>
  );
}

function Selector({ valor, onCambio, opciones }) {
  return (
    <select className="campo w-auto py-1.5 text-xs" value={valor} onChange={(e) => onCambio(e.target.value)}>
      {opciones.map((o) => (
        <option key={o.valor} value={o.valor}>
          {o.texto}
        </option>
      ))}
    </select>
  );
}

/* --------------------------- Barras apiladas --------------------------- */

// columnas: [{ clave, etiqueta, segmentos: [{ nombre, valor, color }], total, crec, resaltar, nota }]
function BarrasApiladas({ columnas, alto = "h-64" }) {
  const max = Math.max(1, ...columnas.map((c) => n(c.total)));
  const ancho = Math.max(280, columnas.length * 64);
  return (
    <div className="overflow-x-auto">
      <div className={`flex ${alto} items-end gap-3 border-b border-marino/15`} style={{ minWidth: ancho }}>
        {columnas.map((c) => (
          <div key={c.clave} className="flex h-full flex-1 flex-col items-center justify-end">
            <span className="text-[11px] font-semibold">{corto(c.total)}</span>
            <span className={`h-4 text-[10px] font-semibold ${c.crec === null || c.crec === undefined ? "" : c.crec >= 0 ? "text-green-700" : "text-red-700"}`}>
              {c.crec === null || c.crec === undefined ? "" : `${c.crec >= 0 ? "+" : ""}${c.crec.toFixed(0)}%`}
            </span>
            <div
              className={`flex w-full max-w-16 flex-col-reverse overflow-hidden rounded-t-md ${c.resaltar ? "ring-2 ring-ocre ring-offset-1" : ""}`}
              style={{ height: `${(n(c.total) / max) * 82}%` }}
            >
              {c.segmentos.map((s) => {
                const parte = n(c.total) > 0 ? (n(s.valor) / n(c.total)) * 100 : 0;
                return (
                  <div
                    key={s.nombre}
                    className="flex items-center justify-center text-[9px] font-semibold text-white"
                    style={{ height: `${parte}%`, background: s.color }}
                    title={`${c.etiqueta} · ${s.nombre}: ${formatearPrecio(s.valor)} (${parte.toFixed(1)}%)`}
                  >
                    {parte >= 12 && (n(c.total) / max) > 0.25 ? `${parte.toFixed(0)}%` : ""}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-3 text-[10px] text-marino/60" style={{ minWidth: ancho }}>
        {columnas.map((c) => (
          <span key={c.clave} className={`flex-1 text-center ${c.resaltar ? "font-semibold text-marino" : ""}`}>
            {c.etiqueta}
            {c.nota && <span className="block text-marino/40">{c.nota}</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------------------- Datos por categoría y mes ---------------------- */

export function useVentasCategoria(vendedor) {
  const [datos, setDatos] = useState(null);
  useEffect(() => {
    let vigente = true;
    obtenerClienteNavegador()
      .rpc("ventas_categoria_mensual", { p_vendedor: vendedor || null })
      .then(({ data }) => vigente && setDatos(data || { detalle: [], notas: [] }));
    return () => {
      vigente = false;
    };
  }, [vendedor]);
  return datos;
}

// Suma por categoría de los meses que cumplen el filtro
function sumarCategorias(datos, filtro) {
  const mapa = new Map();
  for (const f of datos.detalle) {
    if (!filtro(f.mes)) continue;
    const x = mapa.get(f.categoria) || { ventas: 0, unidades: 0 };
    x.ventas += n(f.ventas);
    x.unidades += n(f.unidades);
    mapa.set(f.categoria, x);
  }
  for (const f of datos.notas) {
    if (!filtro(f.mes)) continue;
    const x = mapa.get(SIN_DETALLE) || { ventas: 0, unidades: 0 };
    x.ventas += n(f.ventas);
    x.unidades += n(f.prendas);
    mapa.set(SIN_DETALLE, x);
  }
  return mapa;
}

function ordenCategorias(mapas) {
  const totales = new Map();
  for (const m of mapas) for (const [c, v] of m) totales.set(c, (totales.get(c) || 0) + v.ventas);
  return [...totales.entries()]
    .filter(([, v]) => v > 0)
    .sort((a, b) => (a[0] === SIN_DETALLE ? 1 : b[0] === SIN_DETALLE ? -1 : b[1] - a[1]))
    .map(([c]) => c);
}

function columna(clave, etiqueta, mapa, orden, extra = {}) {
  const total = [...mapa.values()].reduce((s, v) => s + v.ventas, 0);
  return {
    clave,
    etiqueta,
    total,
    segmentos: orden.filter((c) => mapa.has(c)).map((c) => ({ nombre: c, valor: mapa.get(c).ventas, color: colorCat(c) })),
    ...extra,
  };
}

// Tabla: filas = categorías, columnas = períodos; cada celda con $ y % del total; variación entre los dos últimos
function TablaComparativa({ periodos, mapas, orden }) {
  const totales = mapas.map((m) => [...m.values()].reduce((s, v) => s + v.ventas, 0));
  const ult = mapas.length - 1;
  return (
    <div className="-mx-5 mt-4 overflow-x-auto px-5">
      <table className="w-full text-right text-xs" style={{ minWidth: 200 + periodos.length * 110 }}>
        <thead className="text-marino/50">
          <tr>
            <th className="py-1 text-left font-normal">Categoría</th>
            {periodos.map((p) => (
              <th key={p} className="font-normal">{p}</th>
            ))}
            {mapas.length > 1 && <th className="font-normal">Variación</th>}
          </tr>
        </thead>
        <tbody>
          {orden.map((c) => (
            <tr key={c} className="border-t border-marino/5">
              <td className="py-1.5 text-left">
                <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: colorCat(c) }} />
                {c}
              </td>
              {mapas.map((m, i) => {
                const v = m.get(c)?.ventas || 0;
                return (
                  <td key={i}>
                    {v ? (
                      <>
                        <strong>{formatearPrecio(v)}</strong>
                        <span className="block text-[10px] text-marino/50">
                          {totales[i] ? ((v / totales[i]) * 100).toFixed(1) : 0}% · {m.get(c)?.unidades || 0} prendas
                        </span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                );
              })}
              {mapas.length > 1 && (
                <td>
                  <Cambio valor={pct(mapas[ult].get(c)?.ventas || 0, mapas[ult - 1].get(c)?.ventas || 0)} />
                </td>
              )}
            </tr>
          ))}
          <tr className="border-t-2 border-marino/15 font-semibold">
            <td className="py-1.5 text-left">Total</td>
            {totales.map((t, i) => (
              <td key={i}>{formatearPrecio(t)}</td>
            ))}
            {mapas.length > 1 && (
              <td>
                <Cambio valor={pct(totales[ult], totales[ult - 1])} />
              </td>
            )}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------- Comparativo YoY ------------------------- */

export function ComparativoYoY({ datos }) {
  const anios = useMemo(() => {
    const s = new Set([...datos.detalle, ...datos.notas].map((f) => f.mes.slice(0, 4)));
    return [...s].sort();
  }, [datos]);
  const [elegidos, setElegidos] = useState(() => anios.slice(-3));
  const [mes, setMes] = useState("");
  const hoy = new Date();
  const anioActual = String(hoy.getFullYear());
  const mesActual = String(hoy.getMonth() + 1).padStart(2, "0");

  if (!anios.length) return <p className="text-sm text-marino/60">No hay ventas registradas.</p>;
  const lista = anios.filter((a) => elegidos.includes(a));
  const mapas = lista.map((a) => sumarCategorias(datos, (m) => m.startsWith(a) && (!mes || m.slice(5) === mes)));
  const orden = ordenCategorias(mapas);
  const columnas = lista.map((a, i) => {
    const total = [...mapas[i].values()].reduce((s, v) => s + v.ventas, 0);
    const previo = i > 0 ? [...mapas[i - 1].values()].reduce((s, v) => s + v.ventas, 0) : null;
    const enCurso = a === anioActual && (!mes || mes === mesActual);
    return columna(a, a, mapas[i], orden, { crec: i > 0 ? pct(total, previo) : null, nota: enCurso ? "en curso" : null });
  });
  const nombreMes = mes ? MESES_LARGOS[Number(mes) - 1] : "Año completo";

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold">Años:</span>
        {anios.map((a) => (
          <button
            key={a}
            type="button"
            onClick={() => setElegidos((x) => (x.includes(a) ? x.filter((y) => y !== a) : [...x, a]))}
            className={`rounded-full px-3 py-1.5 ${elegidos.includes(a) ? "bg-marino text-white" : "bg-hueso"}`}
          >
            {a}
          </button>
        ))}
        <span className="ml-2 font-semibold">Mes:</span>
        <Selector
          valor={mes}
          onCambio={setMes}
          opciones={[{ valor: "", texto: "Año completo" }, ...MESES_LARGOS.map((m, i) => ({ valor: String(i + 1).padStart(2, "0"), texto: m }))]}
        />
      </div>
      {lista.length === 0 ? (
        <p className="text-sm text-marino/60">Elige al menos un año.</p>
      ) : (
        <>
          <p className="mb-2 text-xs text-marino/60">{nombreMes} de cada año · el % sobre la barra es el crecimiento frente al año anterior elegido.</p>
          <BarrasApiladas columnas={columnas} />
          <Leyenda items={orden.map((c) => ({ texto: c, color: colorCat(c) }))} />
          <TablaComparativa periodos={lista.map((a) => (mes ? `${MESES[Number(mes) - 1]} ${a}` : a))} mapas={mapas} orden={orden} />
          {orden.includes(SIN_DETALLE) && (
            <p className="mt-2 text-[11px] text-marino/50">Gris claro: meses de 2024–2025 que solo tienen el total anotado, sin separar por categoría.</p>
          )}
        </>
      )}
    </>
  );
}

/* ------------------------- Comparativo MoM ------------------------- */

export function ComparativoMoM({ datos }) {
  const meses = useMemo(() => [...new Set([...datos.detalle, ...datos.notas].map((f) => f.mes))].sort(), [datos]);
  const [mesA, setMesA] = useState(() => meses[meses.length - 1] || "");
  const [mesB, setMesB] = useState(() => meses[meses.length - 2] || "");
  if (meses.length < 1) return <p className="text-sm text-marino/60">No hay ventas registradas.</p>;

  const mapaDe = (m) => sumarCategorias(datos, (x) => x === m);
  // Tira de los 12 meses que terminan en el mes elegido, con crecimiento mes a mes
  const idx = meses.indexOf(mesA);
  const tira = meses.slice(Math.max(0, idx - 11), idx + 1);
  const mapasTira = tira.map(mapaDe);
  const ordenTira = ordenCategorias(mapasTira);
  const columnasTira = tira.map((m, i) => {
    const total = [...mapasTira[i].values()].reduce((s, v) => s + v.ventas, 0);
    const previoMes = meses[meses.indexOf(m) - 1];
    const previo = previoMes ? [...mapaDe(previoMes).values()].reduce((s, v) => s + v.ventas, 0) : null;
    return columna(m, mesTexto(m), mapasTira[i], ordenTira, { crec: previo === null ? null : pct(total, previo), resaltar: m === mesA || m === mesB });
  });

  const par = [mesB, mesA].filter(Boolean).sort();
  const mapasPar = par.map(mapaDe);
  const ordenPar = ordenCategorias(mapasPar);
  const opciones = [...meses].reverse().map((m) => ({ valor: m, texto: mesTexto(m, true) }));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold">Mes:</span>
        <Selector valor={mesA} onCambio={setMesA} opciones={opciones} />
        <span className="font-semibold">comparar con:</span>
        <Selector valor={mesB} onCambio={setMesB} opciones={opciones} />
      </div>
      <p className="mb-2 text-xs text-marino/60">Últimos 12 meses hasta {mesTexto(mesA, true)} · el % es el crecimiento frente al mes anterior.</p>
      <BarrasApiladas columnas={columnasTira} alto="h-56" />
      <Leyenda items={ordenTira.map((c) => ({ texto: c, color: colorCat(c) }))} />
      {par.length === 2 && par[0] !== par[1] && (
        <>
          <p className="mt-4 text-sm font-semibold">
            {mesTexto(par[1], true)} vs. {mesTexto(par[0], true)}
          </p>
          <TablaComparativa periodos={par.map((m) => mesTexto(m, true))} mapas={mapasPar} orden={ordenPar} />
        </>
      )}
    </>
  );
}

/* --------------- Barras mensuales con % y estrellas (top 3) --------------- */

// series: [{ nombre, color, valores: { [mes]: valor } }]; parteDe: { [mes]: total } para el %
function BarrasAgrupadas({ meses, series, parteDe, textoParte }) {
  const max = Math.max(1, ...series.flatMap((s) => meses.map((m) => n(s.valores[m]))));
  const top = new Map(
    series.map((s) => [
      s.nombre,
      new Set(
        meses
          .filter((m) => n(s.valores[m]) > 0)
          .sort((a, b) => n(s.valores[b]) - n(s.valores[a]))
          .slice(0, 3)
      ),
    ])
  );
  const ancho = Math.max(280, meses.length * series.length * 40 + meses.length * 12);
  return (
    <div className="overflow-x-auto">
      <div className="flex h-56 items-end gap-3 border-b border-marino/15" style={{ minWidth: ancho }}>
        {meses.map((m) => (
          <div key={m} className="flex h-full flex-1 items-end justify-center gap-1">
            {series.map((s) => {
              const v = n(s.valores[m]);
              const parte = parteDe && n(parteDe[m]) > 0 ? (v / n(parteDe[m])) * 100 : null;
              const estrella = top.get(s.nombre).has(m);
              return (
                <div key={s.nombre} className="flex h-full w-full max-w-12 flex-col items-center justify-end" title={`${mesTexto(m, true)} · ${s.nombre}: ${formatearPrecio(v)}${parte === null ? "" : ` (${parte.toFixed(1)}% ${textoParte})`}${estrella ? " · uno de sus 3 mejores meses" : ""}`}>
                  {estrella && <span className="text-xs leading-none text-ocre">★</span>}
                  <span className="text-[10px] font-semibold leading-tight">{corto(v)}</span>
                  {parte !== null && <span className="text-[9px] leading-tight text-marino/50">{parte.toFixed(0)}%</span>}
                  <div className="w-full rounded-t-[4px]" style={{ height: `${(v / max) * 72}%`, background: s.color }} />
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-3 text-[10px] text-marino/60" style={{ minWidth: ancho }}>
        {meses.map((m) => (
          <span key={m} className="flex-1 text-center">{mesTexto(m)}</span>
        ))}
      </div>
    </div>
  );
}

export function VendedoresBarras({ ganancias, mensual, aporte }) {
  const [vista, setVista] = useState("ventas");
  if (!ganancias.length) return <p className="text-sm text-marino/60">No hay datos en este periodo.</p>;
  const meses = [...new Set(mensual.map((m) => m.mes))].sort();
  const nombres = ganancias.map((g) => g.nombre);
  const totalMes = {};
  for (const m of mensual) totalMes[m.mes] = (totalMes[m.mes] || 0) + n(m[vista]);
  const series = nombres.map((nombre) => ({
    nombre,
    color: colorVend(nombre),
    valores: Object.fromEntries(mensual.filter((m) => m.nombre === nombre).map((m) => [m.mes, n(m[vista])])),
  }));
  const totalVentas = ganancias.reduce((s, g) => s + n(g.ventas), 0);
  const totalGanancia = ganancias.reduce((s, g) => s + n(g.ganancia), 0);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {ganancias.map((g) => (
          <div key={g.nombre} className="rounded-xl bg-hueso p-4">
            <p className="flex items-center gap-1.5 text-xs font-semibold">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colorVend(g.nombre) }} />
              {g.nombre}
            </p>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <div>
                <p className="text-[11px] text-marino/60">Ventas</p>
                <p className="font-serif text-2xl">{formatearPrecio(g.ventas)}</p>
                <p className="text-[11px] text-marino/60">{totalVentas ? ((n(g.ventas) / totalVentas) * 100).toFixed(1) : 0}% del total · {g.n} ventas</p>
              </div>
              <div>
                <p className="text-[11px] text-marino/60">Ganancia</p>
                <p className="font-serif text-2xl">{formatearPrecio(g.ganancia)}</p>
                <p className="text-[11px] text-marino/60">{totalGanancia ? ((n(g.ganancia) / totalGanancia) * 100).toFixed(1) : 0}% del total</p>
              </div>
            </div>
            <div className="mt-2 space-y-0.5 text-[11px] text-marino/70">
              <div className="flex justify-between"><span>− Costo de las prendas</span><span>{formatearPrecio(g.costo)}</span></div>
              <div className="flex justify-between"><span>− Aporte a Brunel ({g.prendas} prendas)</span><span>{formatearPrecio(g.aporte)}</span></div>
              {n(g.comision_dada) > 0 && (
                <div className="flex justify-between"><span>− Comisiones dadas</span><span>{formatearPrecio(g.comision_dada)}</span></div>
              )}
              {n(g.comision_recibida) > 0 && (
                <div className="flex justify-between text-green-800"><span>+ Comisiones recibidas</span><span>{formatearPrecio(g.comision_recibida)}</span></div>
              )}
            </div>
            {g.sin_costo > 0 && <p className="mt-2 text-[11px] text-red-700">{g.sin_costo} ventas sin costo no se incluyen en la ganancia.</p>}
          </div>
        ))}
      </div>
      <div className="mb-3 mt-5 flex rounded-full bg-hueso p-0.5 text-xs sm:w-fit">
        {[["ventas", "Ventas por mes"], ["ganancia", "Ganancia por mes"]].map(([k, t]) => (
          <button key={k} type="button" onClick={() => setVista(k)} className={`flex-1 rounded-full px-4 py-1.5 ${vista === k ? "bg-marino text-white" : ""}`}>
            {t}
          </button>
        ))}
      </div>
      <BarrasAgrupadas meses={meses} series={series} parteDe={totalMes} textoParte="del mes" />
      <Leyenda items={[...nombres.map((x) => ({ texto: x, color: colorVend(x) })), { texto: "★ sus 3 mejores meses", color: "transparent" }]} />
      <p className="mt-2 text-[11px] text-marino/50">
        El % bajo cada número es la parte de {vista === "ventas" ? "las ventas" : "la ganancia"} de ese mes. Ganancia = venta − costo − aporte a Brunel
        ({formatearPrecio(aporte)} por prenda; chaquetas y sacos de lana $10).
      </p>
    </>
  );
}

export function BrunelBarras({ empresaMensual, mensual }) {
  const meses = empresaMensual.map((m) => m.mes).sort();
  if (!meses.length) return null;
  const ventasMes = Object.fromEntries((mensual || []).map((m) => [m.mes, n(m.ventas)]));
  const series = [
    { nombre: "Costo recuperado", color: "#3B5BA5", valores: Object.fromEntries(empresaMensual.map((m) => [m.mes, n(m.costo_devuelto)])) },
    { nombre: "Aportes", color: "#B07F1F", valores: Object.fromEntries(empresaMensual.map((m) => [m.mes, n(m.aportes)])) },
  ];
  return (
    <div className="mt-5">
      <p className="mb-2 text-sm font-semibold">Ingresos para Brunel por mes</p>
      <BarrasAgrupadas meses={meses} series={series} parteDe={ventasMes} textoParte="de las ventas del mes" />
      <Leyenda items={[...series.map((s) => ({ texto: s.nombre, color: s.color })), { texto: "★ 3 mejores meses", color: "transparent" }]} />
      <p className="mt-2 text-[11px] text-marino/50">El % bajo cada número es la parte de las ventas de ese mes que vuelve a Brunel.</p>
    </div>
  );
}

/* --------------------- Ventas y utilidad agrupadas --------------------- */

export const AGRUPACIONES = [
  { clave: "mes", texto: "Mes" },
  { clave: "trimestre", texto: "Trimestre" },
  { clave: "semestre", texto: "Semestre" },
  { clave: "anio", texto: "Año" },
];

// Junta los meses en trimestres, semestres o años (mes sigue igual)
export function agruparMeses(meses, clave) {
  if (clave === "mes") return meses;
  const mapa = new Map();
  for (const m of meses) {
    const [a, mm] = m.mes.split("-");
    const k = Number(mm);
    const grupo = clave === "anio" ? a : clave === "semestre" ? `S${k <= 6 ? 1 : 2} ${a}` : `T${Math.ceil(k / 3)} ${a}`;
    const x = mapa.get(grupo) || { mes: grupo, etiqueta: grupo, ventas: 0, utilidad: null, n: null, prendas: 0, fuente: "detalle" };
    x.ventas += n(m.ventas);
    x.prendas += n(m.prendas);
    if (m.utilidad !== null && m.utilidad !== undefined) x.utilidad = n(x.utilidad) + n(m.utilidad);
    if (m.n !== null && m.n !== undefined) x.n = n(x.n) + n(m.n);
    if (m.fuente === "notas") x.fuente = "notas";
    mapa.set(grupo, x);
  }
  return [...mapa.values()];
}

/* ----------------------- Filtro de tiempo por tarjeta ----------------------- */

const PERIODOS = [
  { clave: "", texto: "Igual que arriba" },
  { clave: "mes", texto: "Este mes" },
  { clave: "mes_pasado", texto: "Mes pasado" },
  { clave: "trimestre", texto: "Este trimestre" },
  { clave: "semestre", texto: "Este semestre" },
  { clave: "anio", texto: "Este año" },
  { clave: "anio_pasado", texto: "Año pasado" },
  { clave: "todo", texto: "Todo" },
];

export function rangoRapido(clave) {
  const h = new Date();
  const y = h.getFullYear();
  const m = h.getMonth();
  const d = (a, b, c) => iso(new Date(a, b, c, 12));
  const hoy = d(y, m, h.getDate());
  if (clave === "mes") return { desde: d(y, m, 1), hasta: hoy };
  if (clave === "mes_pasado") return { desde: d(y, m - 1, 1), hasta: d(y, m, 0) };
  if (clave === "trimestre") return { desde: d(y, Math.floor(m / 3) * 3, 1), hasta: hoy };
  if (clave === "semestre") return { desde: d(y, m < 6 ? 0 : 6, 1), hasta: hoy };
  if (clave === "anio") return { desde: d(y, 0, 1), hasta: hoy };
  if (clave === "anio_pasado") return { desde: d(y - 1, 0, 1), hasta: d(y - 1, 11, 31) };
  return { desde: null, hasta: null };
}

// Tarjeta con su propio período: por defecto usa los datos del período de arriba
export function TarjetaConPeriodo({ titulo, vendedor, datosGlobal, children }) {
  const [clave, setClave] = useState("");
  const [propios, setPropios] = useState(null);
  const [cargando, setCargando] = useState(false);
  useEffect(() => {
    if (!clave) return setPropios(null);
    let vigente = true;
    setCargando(true);
    const r = rangoRapido(clave);
    obtenerClienteNavegador()
      .rpc("balance_datos", { p_desde: r.desde, p_hasta: r.hasta, p_vendedor: vendedor || null })
      .then(({ data }) => {
        if (!vigente) return;
        setPropios(data);
        setCargando(false);
      });
    return () => {
      vigente = false;
    };
  }, [clave, vendedor]);
  const datos = clave && propios ? propios : datosGlobal;
  return (
    <Tarjeta titulo={titulo} accion={<Selector valor={clave} onCambio={setClave} opciones={PERIODOS.map((p) => ({ valor: p.clave, texto: p.texto }))} />}>
      <div className={cargando ? "opacity-60" : ""}>{children(datos)}</div>
    </Tarjeta>
  );
}

/* ----------------------- Compras de mercadería ----------------------- */

export function ComprasMercaderia() {
  const [datos, setDatos] = useState(null);
  const [clave, setClave] = useState("todo");
  useEffect(() => {
    obtenerClienteNavegador()
      .rpc("compras_e_inventario")
      .then(({ data }) => setDatos(data || { compras: [], recibido: [], inventario: [] }));
  }, []);
  if (!datos) return <p className="text-sm text-marino/60">Cargando compras...</p>;

  const r = rangoRapido(clave);
  const dentro = (mes) => (!r.desde || mes >= r.desde.slice(0, 7)) && (!r.hasta || mes <= r.hasta.slice(0, 7));
  const compras = datos.compras.filter((c) => dentro(c.mes));
  const meses = [...new Set(compras.map((c) => c.mes))].sort();
  const porMes = Object.fromEntries(meses.map((m) => [m, compras.filter((c) => c.mes === m).reduce((s, c) => s + n(c.total), 0)]));
  const total = Object.values(porMes).reduce((s, v) => s + v, 0);
  const proveedores = [...compras.reduce((mapa, c) => mapa.set(c.proveedor, (mapa.get(c.proveedor) || 0) + n(c.total)), new Map()).entries()].sort((a, b) => b[1] - a[1]);
  const recibido = datos.recibido.filter((c) => dentro(c.mes));
  const porCategoria = [...recibido.reduce((mapa, c) => {
    const x = mapa.get(c.categoria) || { total: 0, prendas: 0 };
    x.total += n(c.total);
    x.prendas += n(c.prendas);
    return mapa.set(c.categoria, x);
  }, new Map()).entries()].sort((a, b) => b[1].total - a[1].total);
  const totalRecibido = porCategoria.reduce((s, [, v]) => s + v.total, 0);
  const max = Math.max(1, ...Object.values(porMes));

  // Inventario: última foto de cada mes, por categoría
  const fotos = datos.inventario;
  const ultimaPorMes = new Map();
  for (const f of fotos) {
    const m = f.fecha.slice(0, 7);
    if (!ultimaPorMes.has(m) || ultimaPorMes.get(m) < f.fecha) ultimaPorMes.set(m, f.fecha);
  }
  const mesesInv = [...ultimaPorMes.keys()].sort();
  const mapasInv = mesesInv.map((m) => {
    const mapa = new Map();
    for (const f of fotos.filter((x) => x.fecha === ultimaPorMes.get(m))) mapa.set(f.categoria, { ventas: n(f.a_costo), unidades: n(f.prendas) });
    return mapa;
  });
  const ordenInv = ordenCategorias(mapasInv);
  const columnasInv = mesesInv.map((m, i) => {
    const t = [...mapasInv[i].values()].reduce((s, v) => s + v.ventas, 0);
    const p = i > 0 ? [...mapasInv[i - 1].values()].reduce((s, v) => s + v.ventas, 0) : null;
    return columna(m, mesTexto(m), mapasInv[i], ordenInv, { crec: i > 0 ? pct(t, p) : null });
  });

  return (
    <Tarjeta
      titulo="Compras de mercadería e inventario"
      accion={<Selector valor={clave} onCambio={setClave} opciones={PERIODOS.filter((p) => p.clave).map((p) => ({ valor: p.clave, texto: p.texto }))} />}
    >
      {meses.length === 0 ? (
        <p className="text-sm text-marino/60">No hay compras registradas en este periodo.</p>
      ) : (
        <>
          <p className="text-sm">
            Total invertido: <strong>{formatearPrecio(total)}</strong>
          </p>
          <div className="mt-3 overflow-x-auto">
            <div className="flex h-48 items-end gap-3 border-b border-marino/15" style={{ minWidth: Math.max(280, meses.length * 56) }}>
              {meses.map((m, i) => {
                const crec = i > 0 ? pct(porMes[m], porMes[meses[i - 1]]) : null;
                return (
                  <div key={m} className="flex h-full flex-1 flex-col items-center justify-end" title={`${mesTexto(m, true)}: ${formatearPrecio(porMes[m])}`}>
                    <span className="text-[11px] font-semibold">{corto(porMes[m])}</span>
                    <span className={`h-4 text-[10px] font-semibold ${crec === null ? "" : crec >= 0 ? "text-green-700" : "text-red-700"}`}>
                      {crec === null ? "" : `${crec >= 0 ? "+" : ""}${crec.toFixed(0)}%`}
                    </span>
                    <div className="w-full max-w-14 rounded-t-md" style={{ height: `${(porMes[m] / max) * 75}%`, background: "#7A4FB0" }} />
                  </div>
                );
              })}
            </div>
            <div className="mt-1 flex gap-3 text-[10px] text-marino/60" style={{ minWidth: Math.max(280, meses.length * 56) }}>
              {meses.map((m) => (
                <span key={m} className="flex-1 text-center">{mesTexto(m)}</span>
              ))}
            </div>
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-sm font-semibold">¿A quién se le compró más?</p>
              <ul className="space-y-2">
                {proveedores.map(([nombre, v]) => (
                  <li key={nombre} className="text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="truncate">{nombre}</span>
                      <span className="shrink-0">
                        <strong>{formatearPrecio(v)}</strong> · {((v / total) * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-marino/5">
                      <div className="h-2 rounded-full" style={{ width: `${(v / proveedores[0][1]) * 100}%`, background: "#7A4FB0" }} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold">¿En qué categoría se invirtió más?</p>
              {porCategoria.length === 0 ? (
                <p className="text-xs text-marino/60">
                  Se llena cuando registras la mercadería recibida en <strong>Compras de mercadería → + Entrega</strong>, con cada prenda y su costo.
                </p>
              ) : (
                <ul className="space-y-2">
                  {porCategoria.map(([c, v]) => (
                    <li key={c} className="text-xs">
                      <div className="flex justify-between gap-2">
                        <span>{c}</span>
                        <span>
                          <strong>{formatearPrecio(v.total)}</strong> · {((v.total / totalRecibido) * 100).toFixed(1)}% · {v.prendas} prendas
                        </span>
                      </div>
                      <div className="mt-1 h-2 rounded-full bg-marino/5">
                        <div className="h-2 rounded-full" style={{ width: `${(v.total / porCategoria[0][1].total) * 100}%`, background: colorCat(c) }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}

      <div className="mt-6 border-t border-marino/10 pt-4">
        <p className="mb-2 text-sm font-semibold">Inventario a costo, mes a mes</p>
        {mesesInv.length < 2 ? (
          <p className="text-xs text-marino/60">
            Desde el {fotos[0] ? new Date(`${fotos[0].fecha}T12:00:00`).toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" }) : "hoy"} se guarda una
            foto del inventario cada noche. Cuando haya dos meses o más, aquí verás cuánto creció o bajó, por categoría.
            {mapasInv[0] && ` Hoy: ${formatearPrecio([...mapasInv[0].values()].reduce((s, v) => s + v.ventas, 0))} en ${[...mapasInv[0].values()].reduce((s, v) => s + v.unidades, 0)} prendas.`}
          </p>
        ) : (
          <>
            <BarrasApiladas columnas={columnasInv} alto="h-48" />
            <Leyenda items={ordenInv.map((c) => ({ texto: c, color: colorCat(c) }))} />
          </>
        )}
      </div>
    </Tarjeta>
  );
}
