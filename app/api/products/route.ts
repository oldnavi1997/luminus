import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { Prisma } from "@/app/generated/prisma/client";
import { sincronizarProducto } from "@/lib/algolia-sync";
import { primeraEsFoto, MENSAJE_PRIMERA_FOTO, esGif, MENSAJE_GIF } from "@/lib/media";

const productCreateSchema = z.object({
  name: z.string().min(2),
  slug: z.string().min(2),
  description: z.string().optional(),
  price: z.number().positive(),
  comparePrice: z.number().positive().optional().nullable(),
  stockAlmacen: z.number().int().min(0).default(0),
  stockTienda: z.number().int().min(0).default(0),
  // El vacío es "sin SKU", no la cadena vacía: el POS guarda null y busca por null.
  sku: z.string().trim().transform((s) => s || null).nullable().optional(),
  images: z.array(z.string()).refine(primeraEsFoto, MENSAJE_PRIMERA_FOTO).default([]),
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
  featured: z.boolean().default(false),
  skipCharges: z.boolean().default(false),
  active: z.boolean().default(true),
  categoryIds: z.array(z.string()).min(1),
  primaryCategoryId: z.string(),
});

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  const where: Prisma.ProductWhereInput = {};
  const category = searchParams.get("category");
  const search = searchParams.get("search");
  const gender = searchParams.get("gender");
  const frameType = searchParams.get("frameType");
  const featured = searchParams.get("featured");
  const minPrice = searchParams.get("minPrice");
  const maxPrice = searchParams.get("maxPrice");
  const sort = searchParams.get("sort") || "newest";
  const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
  const limit = Math.min(48, parseInt(searchParams.get("limit") || "24"));

  if (!searchParams.has("admin")) {
    where.active = true;
    where.images = { isEmpty: false };
  }
  if (category) where.categories = { some: { slug: category } };
  if (gender) where.gender = gender;
  if (frameType) where.frameType = frameType;
  if (featured === "true") where.featured = true;
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { brand: { contains: search, mode: "insensitive" } },
    ];
  }
  if (minPrice || maxPrice) {
    where.price = {};
    if (minPrice) where.price.gte = new Prisma.Decimal(minPrice);
    if (maxPrice) where.price.lte = new Prisma.Decimal(maxPrice);
  }

  const sortMap: Record<string, Prisma.ProductOrderByWithRelationInput> = {
    price_asc: { price: "asc" },
    price_desc: { price: "desc" },
    newest: { createdAt: "desc" },
    name_asc: { name: "asc" },
  };

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      include: { categories: true },
      orderBy: sortMap[sort] || { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.product.count({ where }),
  ]);

  return NextResponse.json({ products, total, pages: Math.ceil(total / limit), page });
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { categoryIds, primaryCategoryId, ...rest } = productCreateSchema.parse(body);

    // La columna no es única (hay catálogo viejo sin SKU), así que el duplicado
    // se rechaza acá, igual que en el POS.
    if (rest.sku) {
      const dup = await prisma.product.findFirst({ where: { sku: rest.sku } });
      if (dup) {
        return NextResponse.json(
          { error: `Ya existe un producto con el SKU ${rest.sku}` },
          { status: 409 }
        );
      }
    }

    const product = await prisma.product.create({
      data: {
        ...rest,
        // `stock` es el total que el POS lee (y escribe) en cada movimiento.
        // Sin esto el producto nacía con stock = 0 aunque tuviera unidades.
        stock: rest.stockTienda + rest.stockAlmacen,
        price: new Prisma.Decimal(rest.price),
        comparePrice: rest.comparePrice ? new Prisma.Decimal(rest.comparePrice) : null,
        primaryCategoryId,
        categories: { connect: categoryIds.map((id) => ({ id })) },
      },
      include: { categories: true },
    });

    await sincronizarProducto(product.id).catch(console.error);
    return NextResponse.json(product, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
