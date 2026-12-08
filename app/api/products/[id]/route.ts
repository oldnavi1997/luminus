import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { Prisma } from "@/app/generated/prisma/client";
import { sincronizarProducto } from "@/lib/algolia-sync";
import { primeraEsFoto, MENSAJE_PRIMERA_FOTO, esGif, MENSAJE_GIF } from "@/lib/media";
import { CAMPOS_DIMENSION, sincronizarDimensiones } from "@/lib/dimensiones";
import { sincronizarStockTotal } from "@/lib/stock-total";

const variantSelect = {
  id: true,
  name: true,
  slug: true,
  frameColor: true,
  images: true,
  active: true,
} as const;

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      categories: true,
      colorVariants: { select: { variant: { select: variantSelect } } },
      isVariantOf: { select: { product: { select: variantSelect } } },
    },
  });
  if (!product) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const seen = new Set<string>();
  const variants = [
    ...product.colorVariants.map((cv) => cv.variant),
    ...product.isVariantOf.map((cv) => cv.product),
  ].filter((v) => {
    if (seen.has(v.id)) return false;
    seen.add(v.id);
    return true;
  });

  const { colorVariants: _cv, isVariantOf: _iv, ...rest } = product;
  return NextResponse.json({ ...rest, variants });
}

const updateSchema = z.object({
  name: z.string().min(2).optional(),
  slug: z.string().min(2).optional(),
  description: z.string().optional(),
  price: z.number().positive().optional(),
  comparePrice: z.number().positive().optional().nullable(),
  stockAlmacen: z.number().int().min(0).optional(),
  stockTienda: z.number().int().min(0).optional(),
  // El vacío es "sin SKU", no la cadena vacía: el POS guarda null y busca por null.
  sku: z.string().trim().transform((v) => v || null).nullable().optional(),
  images: z.array(z.string()).refine(primeraEsFoto, MENSAJE_PRIMERA_FOTO).optional(),
  photochromicGif: z.string().url().refine(esGif, MENSAJE_GIF).nullable().optional(),
  photochromicPrice: z.number().nonnegative().nullable().optional(),
  blueLightPrice: z.number().nonnegative().nullable().optional(),
  brand: z.string().optional(),
  frameType: z.string().optional(),
  frameMaterial: z.string().optional(),
  frameColor: z.string().optional(),
  lensType: z.string().optional(),
  gender: z.string().optional(),
  dimTotalWidth: z.string().optional(),
  dimLensWidth: z.string().optional(),
  dimFrameHeight: z.string().optional(),
  dimBridgeWidth: z.string().optional(),
  dimTempleLength: z.string().optional(),
  featured: z.boolean().optional(),
  skipCharges: z.boolean().optional(),
  active: z.boolean().optional(),
  categoryIds: z.array(z.string()).optional(),
  primaryCategoryId: z.string().optional(),
  variantIds: z.array(z.string()).optional(),
});

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { id } = await params;
  try {
    const body = await request.json();
    const { variantIds, categoryIds, ...rest } = updateSchema.parse(body);

    // La columna no es única (hay catálogo viejo sin SKU), así que el duplicado
    // se rechaza acá, igual que en el POS.
    if (rest.sku) {
      const dup = await prisma.product.findFirst({
        where: { sku: rest.sku, NOT: { id } },
      });
      if (dup) {
        return NextResponse.json(
          { error: `Ya existe un producto con el SKU ${rest.sku}` },
          { status: 409 }
        );
      }
    }

    const tocaStock = rest.stockTienda !== undefined || rest.stockAlmacen !== undefined;
    const product = await prisma.product.update({
      where: { id },
      data: {
        ...rest,
        ...(rest.price !== undefined && { price: new Prisma.Decimal(rest.price) }),
        ...(rest.comparePrice !== undefined && {
          comparePrice: rest.comparePrice ? new Prisma.Decimal(rest.comparePrice) : null,
        }),
        ...(categoryIds !== undefined && {
          categories: { set: categoryIds.map((cid) => ({ id: cid })) },
        }),
      },
      include: { categories: true },
    });

    // `stock` es el total tienda + almacén que mantiene el POS. Se recalcula en
    // SQL sobre las columnas ya guardadas: si solo llegó una de las dos, la otra
    // es la de la fila, y una venta concurrente no deja el total desfasado.
    if (tocaStock) await sincronizarStockTotal(id);

    const tocaDimensiones = CAMPOS_DIMENSION.some((c) => rest[c] !== undefined);
    if (variantIds !== undefined || tocaDimensiones) {
      await prisma.$transaction(async (tx) => {
        if (variantIds !== undefined) {
          await tx.productColorVariant.deleteMany({
            where: { OR: [{ productId: id }, { variantId: id }] },
          });
          await tx.productColorVariant.createMany({
            data: variantIds.flatMap((vid) => [
              { productId: id, variantId: vid },
              { productId: vid, variantId: id },
            ]),
            skipDuplicates: true,
          });
        }
        // Mismo armazón, mismas medidas: con los vínculos ya escritos.
        await sincronizarDimensiones(tx, id);
      });
    }

    // Por id y después de escribir: si la edición lo desactivó o lo dejó sin
    // imágenes, sincronizarProducto lo saca del índice en vez de reindexarlo.
    await sincronizarProducto(product.id).catch(console.error);
    return NextResponse.json(product);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { id } = await params;
  await prisma.product.delete({ where: { id } });
  await sincronizarProducto(id).catch(console.error);
  return NextResponse.json({ success: true });
}
