"use client";

import { useState } from "react";
import Link from "next/link";
import { useCarrito } from "@/context/CarritoContext";
import { TIENDA } from "@/config/tienda";
import { enlaceWhatsApp, formatearPrecio } from "@/lib/utilidades";
import { IconoCerrar, IconoWhatsApp } from "@/components/tienda/Iconos";

export default function PaginaCarrito() {
  const { items, cargado, cambiarCantidad, quitar, vaciar, subtotal } = useCarrito();
  const [nombre, setNombre] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [listo, setListo] = useState(null); // { nombre, numero, urlWhatsApp }
  const [faltantes, setFaltantes] = useState(null); // prendas con menos stock del pedido

  // Pedido rápido: arma el mensaje y abre WhatsApp con el detalle
  async function enviarPedido(e, lista = items) {
    e?.preventDefault();
    if (nombre.trim().length < 2) return setError("Escribe tu nombre.");
    setEnviando(true);
    setError("");
    try {
      const respuesta = await fetch("/api/pedidos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modo: "rapido",
          cliente: { nombre: nombre.trim() },
          items: lista.map((i) => ({ productoId: i.productoId, talla: i.talla, cantidad: i.cantidad })),
        }),
      });
      const r = await respuesta.json();
      // Piden más de lo que hay: se avisa y el cliente decide si sigue con lo disponible
      if (respuesta.status === 409 && r.faltantes?.length) {
        setFaltantes(r.faltantes);
        setEnviando(false);
        return;
      }
      if (!respuesta.ok || !r.urlWhatsApp) throw new Error(r.error || "No pudimos enviar tu pedido. Intenta de nuevo.");
      setListo({ nombre: nombre.trim(), numero: r.numero, urlWhatsApp: r.urlWhatsApp });
      vaciar();
      window.location.href = r.urlWhatsApp;
    } catch (err) {
      setError(err.message);
      setEnviando(false);
    }
  }

  // Sigue con lo disponible: ajusta el carrito y vuelve a enviar
  function seguirConDisponible() {
    const ajustada = items
      .map((i) => {
        const f = faltantes.find((x) => x.productoId === i.productoId && x.talla === i.talla);
        return f ? { ...i, cantidad: Math.min(i.cantidad, f.disponible) } : i;
      })
      .filter((i) => i.cantidad > 0);
    for (const i of items) {
      const nueva = ajustada.find((x) => x.clave === i.clave);
      if (!nueva) quitar(i.clave);
      else if (nueva.cantidad !== i.cantidad) cambiarCantidad(i.clave, nueva.cantidad);
    }
    setFaltantes(null);
    if (ajustada.length) enviarPedido(null, ajustada);
  }

  if (listo) {
    return (
      <div className="contenedor flex min-h-[55vh] flex-col items-center justify-center pt-10 text-center">
        <p className="etiqueta text-ocre">Pedido #{listo.numero}</p>
        <h1 className="titulo-seccion mt-2">¡Gracias, {listo.nombre.split(" ")[0]}!</h1>
        <p className="mt-3 max-w-md text-sm text-marino/70">
          Recibimos tu pedido. Un asesor coordinará contigo los detalles de pago y entrega por WhatsApp.
        </p>
        <a href={listo.urlWhatsApp} target="_blank" rel="noopener noreferrer" className="btn-ocre mt-6">
          <IconoWhatsApp className="h-5 w-5" /> Abrir WhatsApp
        </a>
        <Link href="/catalogo" className="mt-4 text-xs text-marino/70 underline underline-offset-4">
          Seguir viendo prendas
        </Link>
      </div>
    );
  }

  if (!cargado) {
    return <div className="contenedor min-h-[50vh] pt-10" />;
  }

  if (items.length === 0) {
    return (
      <div className="contenedor flex min-h-[50vh] flex-col items-center justify-center pt-10 text-center">
        <h1 className="titulo-seccion">Tu carrito está vacío</h1>
        <p className="mt-2 text-sm text-marino/60">Descubre nuestras camisas y polos.</p>
        <Link href="/catalogo" className="btn-ocre mt-6">
          Ir al catálogo
        </Link>
      </div>
    );
  }

  const mensaje = [
    "¡Hola Brunel Brand! Quisiera hacer este pedido:",
    "",
    ...items.map(
      (i) => `• ${i.cantidad} x ${i.nombre} — Talla ${i.talla} — ${formatearPrecio(i.precio * i.cantidad)}`
    ),
    "",
    `Total: ${formatearPrecio(subtotal)}`,
  ]
    .filter((l) => l !== null)
    .join("\n");

  const quedaAlgo = faltantes?.some((f) => {
    const i = items.find((x) => x.productoId === f.productoId && x.talla === f.talla);
    return f.disponible > 0 && i;
  }) || items.some((i) => !faltantes?.some((f) => f.productoId === i.productoId && f.talla === i.talla));

  return (
    <div className="contenedor pt-10">
      {faltantes && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-marino/50 p-4 sm:items-center" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-6">
            <h2 className="font-serif text-2xl">No tenemos todo lo que pediste</h2>
            <ul className="mt-4 space-y-2 text-sm">
              {faltantes.map((f) => (
                <li key={`${f.productoId}-${f.talla}`} className="rounded-lg bg-hueso p-3">
                  <span className="font-medium">{f.nombre}</span> · Talla {f.talla}
                  <span className="block text-marino/70">
                    {f.disponible > 0 ? `Pediste ${f.pedido}, máximo disponible: ${f.disponible}` : "Agotado"}
                  </span>
                </li>
              ))}
            </ul>
            {quedaAlgo ? (
              <>
                <p className="mt-4 text-sm">¿Quieres seguir con la compra con lo disponible?</p>
                <button type="button" onClick={seguirConDisponible} className="btn-ocre mt-4 w-full py-3.5">
                  <IconoWhatsApp className="h-5 w-5" /> Sí, seguir con la compra
                </button>
              </>
            ) : (
              <p className="mt-4 text-sm">Por ahora no hay stock de estas prendas.</p>
            )}
            <button type="button" onClick={() => setFaltantes(null)} className="mt-3 w-full text-center text-sm underline underline-offset-4">
              Volver al carrito
            </button>
          </div>
        </div>
      )}
      <h1 className="titulo-seccion">Mi carrito</h1>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_380px]">
        {/* Productos */}
        <ul className="divide-y divide-marino/10 border-y border-marino/10">
          {items.map((i) => (
            <li key={i.clave} className="flex gap-4 py-5">
              <Link href={`/producto/${i.slug}`} className="aspect-[3/4] w-20 shrink-0 overflow-hidden rounded-lg bg-hueso-oscuro sm:w-24">
                {i.imagen && <img src={i.imagen} alt={i.nombre} className="h-full w-full object-cover" />}
              </Link>
              <div className="flex flex-1 flex-col">
                <div className="flex justify-between gap-2">
                  <div>
                    <Link href={`/producto/${i.slug}`} className="text-sm font-medium leading-snug hover:text-ocre">
                      {i.nombre}
                    </Link>
                    <p className="mt-1 text-xs text-marino/60">Talla {i.talla}</p>
                  </div>
                  <button type="button" onClick={() => quitar(i.clave)} aria-label="Quitar producto" className="h-8 w-8 shrink-0 text-marino/50 hover:text-marino">
                    <IconoCerrar className="h-5 w-5" />
                  </button>
                </div>
                <div className="mt-auto flex items-center justify-between pt-3">
                  <div className="flex items-center rounded-full border border-marino/25 bg-white">
                    <button type="button" className="h-9 w-9" onClick={() => cambiarCantidad(i.clave, i.cantidad - 1)} aria-label="Restar">
                      −
                    </button>
                    <span className="w-7 text-center text-sm font-semibold">{i.cantidad}</span>
                    <button type="button" className="h-9 w-9" onClick={() => cambiarCantidad(i.clave, i.cantidad + 1)} aria-label="Sumar">
                      +
                    </button>
                  </div>
                  <span className="font-semibold">{formatearPrecio(i.precio * i.cantidad)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>

        {/* Resumen */}
        <aside className="h-fit rounded-2xl bg-white p-6 lg:sticky lg:top-24">
          <h2 className="font-serif text-2xl">Resumen</h2>
          <div className="mt-4 flex justify-between text-sm">
            <span>Subtotal</span>
            <span className="font-semibold">{formatearPrecio(subtotal)}</span>
          </div>
          {TIENDA.pagoEnLinea && <p className="mt-1 text-xs text-marino/60">El envío se calcula en el siguiente paso según tu provincia.</p>}

          {TIENDA.pagoEnLinea ? (
            <>
              <Link href="/checkout" className="btn-ocre mt-6 w-full py-4">
                Continuar al pago
              </Link>
              <p className="mt-2 text-center text-[11px] text-marino/50">Pago seguro con tarjeta vía PayPhone</p>
              <a href={enlaceWhatsApp(TIENDA.whatsapp[0]?.numero, mensaje)} target="_blank" rel="noopener noreferrer" className="btn-borde mt-4 w-full">
                <IconoWhatsApp className="h-5 w-5" /> Prefiero pedir por WhatsApp
              </a>
            </>
          ) : (
            <form onSubmit={enviarPedido} className="mt-6">
              <label className="text-sm font-medium" htmlFor="nombre-pedido">
                Tu nombre
              </label>
              <input
                id="nombre-pedido"
                className="campo mt-1"
                placeholder="Nombre y apellido"
                autoComplete="name"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
              />
              {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
              <button type="submit" disabled={enviando} className="btn-ocre mt-3 w-full py-4">
                <IconoWhatsApp className="h-5 w-5" /> {enviando ? "Enviando..." : "Enviar pedido por WhatsApp"}
              </button>
              <p className="mt-2 text-center text-[11px] text-marino/50">Un asesor coordinará contigo el pago y la entrega.</p>
            </form>
          )}
          <button type="button" onClick={vaciar} className="mt-3 w-full text-center text-xs text-marino/60 underline underline-offset-4">
            Vaciar carrito
          </button>
        </aside>
      </div>
    </div>
  );
}
