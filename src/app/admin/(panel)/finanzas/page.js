"use client";

import { useEffect, useState } from "react";
import { obtenerClienteNavegador } from "@/lib/supabase/cliente";
import { formatearPrecio } from "@/lib/utilidades";

const n = (v) => Number(v) || 0;
const hoyIso = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const fechaTexto = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" });

// Caja y deudas: cuánta plata hay para reinvertir y cuánto se debe en préstamos
export default function Finanzas() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [nuevoPrestamo, setNuevoPrestamo] = useState(false);
  const [nuevoGasto, setNuevoGasto] = useState(false);
  const [editarInicio, setEditarInicio] = useState(false);

  async function cargar() {
    const { data, error } = await obtenerClienteNavegador().rpc("finanzas_resumen");
    if (error) setError(error.message);
    else {
      setError("");
      setDatos(data);
    }
  }
  useEffect(() => {
    cargar();
  }, []);

  if (!datos) return <p className="text-sm text-marino/60">{error || "Cargando..."}</p>;

  const caja = n(datos.caja);
  const inventario = n(datos.inventario?.a_costo);

  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl">Caja y deudas</h1>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className={`rounded-2xl p-4 ${caja >= 0 ? "bg-green-50" : "bg-red-50"}`}>
          <p className="text-xs text-marino/60">Plata para reinvertir</p>
          <p className={`mt-1 font-serif text-3xl ${caja >= 0 ? "text-green-800" : "text-red-700"}`}>{formatearPrecio(caja)}</p>
        </div>
        <div className="rounded-2xl bg-white p-4">
          <p className="text-xs text-marino/60">Mercadería en bodega (a costo)</p>
          <p className="mt-1 font-serif text-3xl">{formatearPrecio(inventario)}</p>
          <p className="text-[11px] text-marino/50">{n(datos.inventario?.prendas)} prendas</p>
        </div>
        <div className={`rounded-2xl p-4 ${n(datos.deuda_total) > 0 ? "bg-orange-50" : "bg-white"}`}>
          <p className="text-xs text-marino/60">Deuda por pagar</p>
          <p className="mt-1 font-serif text-3xl">{formatearPrecio(datos.deuda_total)}</p>
        </div>
      </div>

      {/* Cómo se calcula la caja */}
      <section className="rounded-2xl bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-xl">Cómo se calcula</h2>
          <span className="text-xs text-marino/60">
            Desde {fechaTexto(datos.inicio)} ·{" "}
            <button type="button" className="underline" onClick={() => setEditarInicio((v) => !v)}>
              cambiar punto de partida
            </button>
          </span>
        </div>
        {editarInicio && (
          <FormInicio
            inicio={datos.inicio}
            monto={datos.saldo_inicial}
            onListo={() => {
              setEditarInicio(false);
              cargar();
            }}
          />
        )}
        <dl className="mt-3 space-y-1.5 text-sm">
          <Fila texto="Plata con la que se empezó" valor={datos.saldo_inicial} />
          <Fila texto="+ Costo recuperado de las ventas" valor={datos.costo_recuperado} />
          <Fila texto="+ Aportes a Brunel" valor={datos.aportes} />
          <Fila texto="+ Préstamos recibidos" valor={datos.prestamos_recibidos} />
          <Fila texto="− Compras de mercadería" valor={-n(datos.compras)} />
          <Fila texto="− Gastos (envíos, salidas, otros)" valor={-n(datos.gastos)} />
          <Fila texto="− Pagos de deuda" valor={-n(datos.pagos_deuda)} />
          <div className="flex justify-between border-t border-marino/10 pt-2 font-semibold">
            <dt>= Plata para reinvertir</dt>
            <dd className={caja >= 0 ? "text-green-800" : "text-red-700"}>{formatearPrecio(caja)}</dd>
          </div>
        </dl>
        {caja < 0 && (
          <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-800">
            Sale en negativo porque se compró más mercadería de la que han devuelto las ventas. Si esas compras se hicieron con
            un préstamo, regístralo abajo; si había plata guardada antes, ponla en “cambiar punto de partida”.
          </p>
        )}
      </section>

      {/* Gastos que salen de la caja */}
      <section className="rounded-2xl bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-xl">Gastos</h2>
          <button type="button" onClick={() => setNuevoGasto((v) => !v)} className="btn-ocre px-4 py-2 text-xs">
            + Gasto
          </button>
        </div>
        <p className="mt-1 text-xs text-marino/60">
          Envíos, salidas y todo lo que se paga con la plata de Brunel. Las compras de ropa van en Compras de mercadería.
        </p>
        {nuevoGasto && (
          <FormGasto
            onListo={() => {
              setNuevoGasto(false);
              cargar();
            }}
          />
        )}
        {(datos.gastos_lista || []).length > 0 && (
          <ul className="mt-3 divide-y divide-marino/10 rounded-lg bg-hueso/60 text-sm">
            {datos.gastos_lista.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span>
                  {g.concepto}
                  <span className="text-xs text-marino/50"> · {fechaTexto(g.fecha)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <strong>{formatearPrecio(g.monto)}</strong>
                  <button
                    type="button"
                    className="text-red-700"
                    aria-label="Borrar gasto"
                    onClick={async () => {
                      if (!confirm("¿Borrar este gasto?")) return;
                      const { error } = await obtenerClienteNavegador().from("gastos_caja").delete().eq("id", g.id);
                      if (error) setError(error.message);
                      cargar();
                    }}
                  >
                    ✕
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Préstamos */}
      <section className="rounded-2xl bg-white p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-serif text-xl">Préstamos</h2>
            <p className="text-xs text-marino/60">Solo plata que alguien le prestó a Brunel.</p>
          </div>
          <button type="button" onClick={() => setNuevoPrestamo((v) => !v)} className="btn-ocre px-4 py-2 text-xs">
            + Préstamo
          </button>
        </div>
        {nuevoPrestamo && (
          <FormPrestamo
            onListo={() => {
              setNuevoPrestamo(false);
              cargar();
            }}
          />
        )}
        {datos.prestamos.length === 0 ? (
          <p className="mt-3 text-sm text-marino/60">No hay préstamos registrados.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {datos.prestamos.map((p) => (
              <Prestamo key={p.id} prestamo={p} caja={caja} onCambio={cargar} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Fila({ texto, valor }) {
  return (
    <div className="flex justify-between">
      <dt className="text-marino/70">{texto}</dt>
      <dd>{formatearPrecio(valor)}</dd>
    </div>
  );
}

function Prestamo({ prestamo: p, caja, onCambio }) {
  const [pagando, setPagando] = useState(false);
  const [monto, setMonto] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const pendiente = n(p.pendiente);
  const avance = n(p.monto) > 0 ? Math.min(100, (n(p.pagado) / n(p.monto)) * 100) : 0;

  async function pagar(e) {
    e.preventDefault();
    const valor = Number(String(monto).replace(",", "."));
    if (!Number.isFinite(valor) || valor <= 0) return setMensaje("Escribe el monto.");
    setGuardando(true);
    setMensaje("");
    const { error } = await obtenerClienteNavegador().rpc("pagar_deuda", { p_prestamo_id: p.id, p_monto: valor });
    setGuardando(false);
    if (error) return setMensaje(error.message);
    setPagando(false);
    setMonto("");
    onCambio();
  }

  async function borrarPago(id) {
    if (!confirm("¿Borrar este pago de deuda?")) return;
    const { error } = await obtenerClienteNavegador().from("prestamo_pagos").delete().eq("id", id);
    if (error) return setMensaje(error.message);
    onCambio();
  }

  return (
    <li className="rounded-xl bg-hueso/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{p.prestamista}</p>
          <p className="text-xs text-marino/60">
            Prestó {formatearPrecio(p.monto)} el {fechaTexto(p.fecha)}
            {p.entra_caja === false && " · no suma a la caja"}
            {p.nota ? ` · ${p.nota}` : ""}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-marino/60">Falta pagar</p>
          <p className={`font-serif text-xl ${pendiente > 0 ? "" : "text-green-800"}`}>{pendiente > 0 ? formatearPrecio(pendiente) : "Pagado"}</p>
        </div>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white">
        <div className="h-full rounded-full bg-green-600" style={{ width: `${avance}%` }} />
      </div>

      {pendiente > 0 && (
        <div className="mt-3">
          {pagando ? (
            <form onSubmit={pagar} className="flex flex-wrap items-center gap-2">
              <input
                className="campo w-32 py-2"
                inputMode="decimal"
                placeholder="Monto $"
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
                autoFocus
              />
              <button type="submit" disabled={guardando} className="btn-marino px-4 py-2 text-xs">
                {guardando ? "Pagando..." : "Confirmar pago"}
              </button>
              <button type="button" onClick={() => setPagando(false)} className="text-xs underline">
                Cancelar
              </button>
              <span className="text-[11px] text-marino/60">
                Disponible para reinvertir: {formatearPrecio(Math.max(0, caja))}
              </span>
            </form>
          ) : (
            <button type="button" onClick={() => setPagando(true)} className="btn-marino px-4 py-2 text-xs">
              Pagar deuda
            </button>
          )}
        </div>
      )}
      {mensaje && <p className="mt-2 text-xs text-red-700">{mensaje}</p>}

      {p.pagos.length > 0 && (
        <ul className="mt-3 divide-y divide-marino/10 rounded-lg bg-white text-xs">
          {p.pagos.map((pg) => (
            <li key={pg.id} className="flex items-center justify-between px-3 py-2">
              <span>{fechaTexto(pg.fecha)}</span>
              <span className="flex items-center gap-2">
                <strong>{formatearPrecio(pg.monto)}</strong>
                <button type="button" onClick={() => borrarPago(pg.id)} className="text-red-700" aria-label="Borrar pago">✕</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function FormGasto({ onListo }) {
  const [concepto, setConcepto] = useState("");
  const [monto, setMonto] = useState("");
  const [fecha, setFecha] = useState(hoyIso());
  const [mensaje, setMensaje] = useState("");
  async function guardar(e) {
    e.preventDefault();
    const valor = Number(String(monto).replace(",", "."));
    if (!concepto.trim()) return setMensaje("Escribe en qué se gastó.");
    if (!Number.isFinite(valor) || valor <= 0) return setMensaje("Escribe el monto.");
    const { error } = await obtenerClienteNavegador().from("gastos_caja").insert({ concepto: concepto.trim(), monto: valor, fecha });
    if (error) return setMensaje(error.message);
    onListo();
  }
  return (
    <form onSubmit={guardar} className="mt-3 grid gap-2 rounded-xl bg-hueso/60 p-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
      <input className="campo py-2" placeholder="¿En qué se gastó? (ej. envío Servientrega)" value={concepto} onChange={(e) => setConcepto(e.target.value)} autoFocus />
      <input className="campo py-2" inputMode="decimal" placeholder="Monto $" value={monto} onChange={(e) => setMonto(e.target.value)} />
      <input type="date" className="campo py-2" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      <button type="submit" className="btn-marino px-4 py-2 text-xs">Guardar</button>
      {mensaje && <span className="text-xs text-red-700 sm:col-span-4">{mensaje}</span>}
    </form>
  );
}

function FormPrestamo({ onListo }) {
  const [prestamista, setPrestamista] = useState("");
  const [monto, setMonto] = useState("");
  const [fecha, setFecha] = useState(hoyIso());
  const [nota, setNota] = useState("");
  const [entraCaja, setEntraCaja] = useState(true);
  const [mensaje, setMensaje] = useState("");
  async function guardar(e) {
    e.preventDefault();
    const valor = Number(String(monto).replace(",", "."));
    if (!prestamista.trim()) return setMensaje("Escribe quién prestó.");
    if (!Number.isFinite(valor) || valor <= 0) return setMensaje("Escribe el monto.");
    const { error } = await obtenerClienteNavegador()
      .from("prestamos")
      .insert({ prestamista: prestamista.trim(), monto: valor, fecha, nota: nota.trim() || null, entra_caja: entraCaja });
    if (error) return setMensaje(error.message);
    onListo();
  }
  return (
    <form onSubmit={guardar} className="mt-3 grid gap-2 rounded-xl bg-hueso/60 p-3 sm:grid-cols-2">
      <input className="campo py-2" placeholder="¿Quién prestó?" value={prestamista} onChange={(e) => setPrestamista(e.target.value)} autoFocus />
      <input className="campo py-2" inputMode="decimal" placeholder="Monto $" value={monto} onChange={(e) => setMonto(e.target.value)} />
      <input type="date" className="campo py-2" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      <input className="campo py-2" placeholder="Nota (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
      <label className="flex items-start gap-2 text-xs sm:col-span-2">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-ocre" checked={entraCaja} onChange={(e) => setEntraCaja(e.target.checked)} />
        <span>
          Suma a la plata para reinvertir
          <span className="block text-marino/50">Desmárcalo si esa plata ya se gastó antes (por ejemplo, en una compra ya registrada).</span>
        </span>
      </label>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button type="submit" className="btn-marino px-5 py-2 text-xs">Guardar préstamo</button>
        {mensaje && <span className="text-xs text-red-700">{mensaje}</span>}
      </div>
    </form>
  );
}

function FormInicio({ inicio, monto, onListo }) {
  const [fecha, setFecha] = useState(inicio);
  const [valor, setValor] = useState(String(n(monto)));
  const [mensaje, setMensaje] = useState("");
  async function guardar(e) {
    e.preventDefault();
    const num = Number(String(valor).replace(",", "."));
    if (!Number.isFinite(num)) return setMensaje("Monto inválido.");
    const { error } = await obtenerClienteNavegador()
      .from("configuracion")
      .upsert({ clave: "caja_inicio", valor: { fecha, monto: num } });
    if (error) return setMensaje(error.message);
    onListo();
  }
  return (
    <form onSubmit={guardar} className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-hueso/60 p-3 text-xs">
      <label>
        Desde
        <input type="date" className="campo mt-1 py-2" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      </label>
      <label>
        Plata que había ese día $
        <input className="campo mt-1 w-32 py-2" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
      </label>
      <button type="submit" className="btn-marino px-4 py-2 text-xs">Guardar</button>
      {mensaje && <span className="text-red-700">{mensaje}</span>}
    </form>
  );
}
