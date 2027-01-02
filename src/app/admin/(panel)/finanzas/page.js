"use client";

import { useEffect, useState } from "react";
import { obtenerClienteNavegador } from "@/lib/supabase/cliente";
import { formatearPrecio } from "@/lib/utilidades";

const n = (v) => Number(v) || 0;
const hoyIso = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const fechaTexto = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" });

// Caja y deudas: cuánta plata hay para reposición de inventario y cuánto se debe en préstamos
export default function Finanzas() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [nuevoPrestamo, setNuevoPrestamo] = useState(false);
  const [nuevoRetiro, setNuevoRetiro] = useState(false);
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
  // Deudas pagadas por completo antes de este mes no se arrastran
  const inicioMes = hoyIso().slice(0, 8) + "01";
  const prestamosVisibles = (datos.prestamos || []).filter((p) => {
    if (n(p.pendiente) > 0) return true;
    const ultimo = (p.pagos || []).reduce((m, pg) => (pg.fecha > m ? pg.fecha : m), p.fecha);
    return ultimo >= inicioMes;
  });
  const inventario = n(datos.inventario?.a_costo);

  return (
    <div className="space-y-5">
      <h1 className="font-serif text-3xl">Caja y deudas</h1>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className={`rounded-2xl p-4 ${caja >= 0 ? "bg-green-50" : "bg-red-50"}`}>
          <p className="text-xs text-marino/60">Reposición de Inventario</p>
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
          <Fila texto="+ Costo recuperado de las ventas" valor={datos.costo_recuperado} />
          <Fila texto="+ Aportes a Brunel" valor={datos.aportes} />
          <Fila texto="− Compras de mercadería" valor={-n(datos.compras)} />
          <Fila texto="− Pagos de deudas" valor={-n(datos.pagos_deuda)} />
          <Fila texto="− Ajustes a mano" valor={-n(datos.retiros)} />
          <div className="flex justify-between border-t border-marino/10 pt-2 font-semibold">
            <dt>= Reposición de Inventario</dt>
            <dd className={caja >= 0 ? "text-green-800" : "text-red-700"}>{formatearPrecio(caja)}</dd>
          </div>
        </dl>
        {caja < 0 && (
          <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-800">
            Sale en negativo porque se compró más mercadería de la que han devuelto las ventas desde la fecha de inicio.
          </p>
        )}
      </section>

      {/* Plata restada a mano */}
      <section className="rounded-2xl bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-xl">Restar plata</h2>
          <button type="button" onClick={() => setNuevoRetiro((v) => !v)} className="btn-ocre px-4 py-2 text-xs">
            − Restar
          </button>
        </div>
        <p className="mt-1 text-xs text-marino/60">Para sacar plata de la reposición de inventario o cuadrarla con la cuenta bancaria.</p>
        {nuevoRetiro && (
          <FormRetiro
            onListo={() => {
              setNuevoRetiro(false);
              cargar();
            }}
          />
        )}
        {(datos.retiros_lista || []).length > 0 && (
          <ul className="mt-3 divide-y divide-marino/10 rounded-lg bg-hueso/60 text-sm">
            {datos.retiros_lista.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span>
                  {g.motivo || "Sin motivo"}
                  <span className="text-xs text-marino/50"> · {fechaTexto(g.fecha)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <strong>{n(g.monto) < 0 ? "+" : "−"}{formatearPrecio(Math.abs(n(g.monto)))}</strong>
                  <button
                    type="button"
                    className="text-red-700"
                    aria-label="Borrar"
                    onClick={async () => {
                      if (!confirm("¿Borrar este registro? La plata vuelve a sumarse.")) return;
                      const { error } = await obtenerClienteNavegador().from("caja_retiros").delete().eq("id", g.id);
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
            <p className="text-xs text-marino/60">Cada pago de deuda se resta de la reposición de inventario. Las deudas pagadas en meses anteriores ya no se muestran.</p>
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
        {prestamosVisibles.length === 0 ? (
          <p className="mt-3 text-sm text-marino/60">No hay deudas pendientes este mes.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {prestamosVisibles.map((p) => (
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

function FormRetiro({ onListo }) {
  const [monto, setMonto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [fecha, setFecha] = useState(hoyIso());
  const [mensaje, setMensaje] = useState("");
  async function guardar(e) {
    e.preventDefault();
    const valor = Number(String(monto).replace(",", "."));
    if (!Number.isFinite(valor) || valor <= 0) return setMensaje("Escribe el monto.");
    const { error } = await obtenerClienteNavegador().from("caja_retiros").insert({ monto: valor, motivo: motivo.trim() || null, fecha });
    if (error) return setMensaje(error.message);
    onListo();
  }
  return (
    <form onSubmit={guardar} className="mt-3 grid gap-2 rounded-xl bg-hueso/60 p-3 sm:grid-cols-[1fr_2fr_1fr_auto]">
      <input className="campo py-2" inputMode="decimal" placeholder="Monto $" value={monto} onChange={(e) => setMonto(e.target.value)} autoFocus />
      <input className="campo py-2" placeholder="Motivo (opcional)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <input type="date" className="campo py-2" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      <button type="submit" className="btn-marino px-4 py-2 text-xs">Restar</button>
      {mensaje && <span className="text-xs text-red-700 sm:col-span-4">{mensaje}</span>}
    </form>
  );
}

function FormPrestamo({ onListo }) {
  const [prestamista, setPrestamista] = useState("");
  const [monto, setMonto] = useState("");
  const [fecha, setFecha] = useState(hoyIso());
  const [nota, setNota] = useState("");
  const [mensaje, setMensaje] = useState("");
  async function guardar(e) {
    e.preventDefault();
    const valor = Number(String(monto).replace(",", "."));
    if (!prestamista.trim()) return setMensaje("Escribe quién prestó.");
    if (!Number.isFinite(valor) || valor <= 0) return setMensaje("Escribe el monto.");
    const { error } = await obtenerClienteNavegador()
      .from("prestamos")
      .insert({ prestamista: prestamista.trim(), monto: valor, fecha, nota: nota.trim() || null, entra_caja: false });
    if (error) return setMensaje(error.message);
    onListo();
  }
  return (
    <form onSubmit={guardar} className="mt-3 grid gap-2 rounded-xl bg-hueso/60 p-3 sm:grid-cols-2">
      <input className="campo py-2" placeholder="¿Quién prestó?" value={prestamista} onChange={(e) => setPrestamista(e.target.value)} autoFocus />
      <input className="campo py-2" inputMode="decimal" placeholder="Monto $" value={monto} onChange={(e) => setMonto(e.target.value)} />
      <input type="date" className="campo py-2" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      <input className="campo py-2" placeholder="Nota (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
      <div className="flex items-center gap-3 sm:col-span-2">
        <button type="submit" className="btn-marino px-5 py-2 text-xs">Guardar préstamo</button>
        {mensaje && <span className="text-xs text-red-700">{mensaje}</span>}
      </div>
    </form>
  );
}

function FormInicio({ inicio, monto, onListo }) {
  const [fecha, setFecha] = useState(inicio);
  const [mensaje, setMensaje] = useState("");
  async function guardar(e) {
    e.preventDefault();
    const { error } = await obtenerClienteNavegador()
      .from("configuracion")
      .upsert({ clave: "caja_inicio", valor: { fecha, monto: 0 } });
    if (error) return setMensaje(error.message);
    onListo();
  }
  return (
    <form onSubmit={guardar} className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-hueso/60 p-3 text-xs">
      <label>
        Desde
        <input type="date" className="campo mt-1 py-2" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      </label>
      <button type="submit" className="btn-marino px-4 py-2 text-xs">Guardar</button>
      {mensaje && <span className="text-red-700">{mensaje}</span>}
    </form>
  );
}
