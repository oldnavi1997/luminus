import { prisma } from "@/lib/prisma";

/**
 * `Product.stock` es el total tienda + almacén. La web no lo usa (calcula la
 * disponibilidad con `stockDisponible`), pero el POS sí lo escribe en cada
 * movimiento y lo leía. Cuando el admin creaba o editaba un producto sin
 * mantenerlo, el producto quedaba con unidades y `stock = 0`, y el POS lo
 * listaba como agotado (SKU 763–795 en producción, 2026-12-08).
 *
 * Quien escriba `stockTienda` o `stockAlmacen` sin `increment`/`decrement`
 * tiene que llamar a esto después.
 */
export async function sincronizarStockTotal(id: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "Product" SET stock = "stockTienda" + "stockAlmacen"
    WHERE id = ${id} AND stock <> "stockTienda" + "stockAlmacen"`;
}
