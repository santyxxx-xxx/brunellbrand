import { NextResponse } from "next/server";
import { obtenerClienteAdmin } from "@/lib/supabase/admin";
import { obtenerClienteServidor } from "@/lib/supabase/servidor";
import { validarCliente, validarClienteRapido, validarItems } from "@/lib/pedidos/validar";
import { calcularPedido, crearPedido, iniciarPago, ErrorPedido } from "@/lib/pedidos/servidor";
import { urlSitio } from "@/lib/sitio";
import { TIENDA } from "@/config/tienda";
import { enlaceWhatsApp, mensajePedidoRapido, mensajePedidoWhatsApp } from "@/lib/utilidades";

export const dynamic = "force-dynamic";

// Crea un pedido desde el checkout y devuelve la URL de pago.
// Los precios, el envío y el total se calculan aquí con datos de la base de datos.
export async function POST(request) {
  let cuerpo;
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }

  // Pedido rápido (sin pasarela): solo el nombre; un asesor coordina el resto por WhatsApp
  const rapido = cuerpo?.modo === "rapido" && !TIENDA.pagoEnLinea;

  if (!rapido && !cuerpo?.aceptaPoliticas) {
    return NextResponse.json({ error: "Debes aceptar la política de privacidad y las condiciones de compra." }, { status: 400 });
  }

  const validacionCliente = rapido ? validarClienteRapido(cuerpo.cliente) : validarCliente(cuerpo.cliente);
  if (!validacionCliente.ok) {
    return NextResponse.json({ error: "Revisa los datos del formulario.", errores: validacionCliente.errores }, { status: 400 });
  }
  const validacionItems = validarItems(cuerpo.items);
  if (!validacionItems.ok) return NextResponse.json({ error: validacionItems.error }, { status: 400 });

  const tarifaId = rapido ? null : parseInt(cuerpo.tarifaId, 10);
  if (!rapido && !Number.isFinite(tarifaId)) return NextResponse.json({ error: "Elige una opción de envío." }, { status: 400 });

  try {
    const admin = obtenerClienteAdmin();
    const { cliente } = validacionCliente;

    // ¿Cliente con sesión iniciada? (opcional)
    let userId = null;
    try {
      const sesion = await obtenerClienteServidor();
      const { data } = await sesion.auth.getUser();
      userId = data?.user?.id || null;
    } catch {
      userId = null;
    }

    const calculo = await calcularPedido(admin, validacionItems.items, tarifaId, cliente.provincia);

    // Pedido rápido: no se guarda en el panel (se registra al vender); solo se arma el mensaje con su número
    if (rapido) {
      const { data: numero, error: errorNumero } = await admin.rpc("siguiente_numero_web");
      if (errorNumero) throw new ErrorPedido("No pudimos preparar tu pedido. Intenta de nuevo.", 500);
      const mensaje = mensajePedidoRapido({ numero, cliente_nombre: cliente.nombre, subtotal: calculo.subtotal }, calculo.lineas);
      return NextResponse.json({ numero, urlWhatsApp: enlaceWhatsApp(TIENDA.whatsapp[0]?.numero, mensaje) });
    }

    const pedido = await crearPedido(admin, { cliente, calculo, userId });

    if (userId && cuerpo.guardarDireccion && !rapido) {
      await admin.from("perfiles_clientes").upsert({
        user_id: userId,
        nombre: cliente.nombre,
        cedula: cliente.cedula || null,
        telefono: cliente.telefono,
        provincia: cliente.provincia,
        ciudad: cliente.ciudad,
        sector: cliente.sector,
        direccion: cliente.direccion,
        referencia: cliente.referencia || null,
      });
    }

    const urlPedido = `/pedido/${pedido.id}?t=${pedido.token_acceso}`;

    // Sin pasarela: el pedido queda guardado y se termina por WhatsApp
    if (!TIENDA.pagoEnLinea) {
      const mensaje = mensajePedidoWhatsApp(pedido, calculo.lineas);
      return NextResponse.json({
        pedidoId: pedido.id,
        numero: pedido.numero,
        urlPedido,
        urlWhatsApp: enlaceWhatsApp(TIENDA.whatsapp[0]?.numero, mensaje),
      });
    }

    const pago = await iniciarPago(admin, pedido, urlSitio(request));

    return NextResponse.json({
      pedidoId: pedido.id,
      numero: pedido.numero,
      urlPedido,
      urlPago: pago.url,
      aviso: pago.error || null,
    });
  } catch (error) {
    if (error instanceof ErrorPedido) {
      return NextResponse.json({ error: error.message, ...(error.datos || {}) }, { status: error.estado });
    }
    console.error("[api/pedidos]", error);
    return NextResponse.json({ error: "Ocurrió un error inesperado. Intenta de nuevo." }, { status: 500 });
  }
}
