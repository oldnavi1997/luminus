-- CreateEnum
CREATE TYPE "TipoPagoCajero" AS ENUM ('FIJO', 'POR_HORA', 'FIJO_COMISION');

-- CreateEnum
CREATE TYPE "TipoAjusteAsistencia" AS ENUM ('FALTA', 'TARDANZA', 'PRESENTE');

-- CreateTable
CREATE TABLE "empleado_config" (
    "userId" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "tipoPago" "TipoPagoCajero" NOT NULL DEFAULT 'FIJO',
    "sueldoQuincenal" DECIMAL(10,2),
    "tarifaHora" DECIMAL(10,2),
    "comisionPct" DECIMAL(5,2),
    "horaEntrada" TEXT NOT NULL DEFAULT '09:00',
    "toleranciaMin" INTEGER NOT NULL DEFAULT 10,
    "diasLaborables" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::INTEGER[],
    "descuentoTardanza" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "empleado_config_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "asistencia_ajustes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" "TipoAjusteAsistencia" NOT NULL,
    "horas" DECIMAL(4,2),
    "nota" TEXT,
    "creadoPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asistencia_ajustes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos_planilla" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "monto" DECIMAL(10,2) NOT NULL,
    "detalle" JSONB NOT NULL,
    "nota" TEXT,
    "pagadoPorId" TEXT NOT NULL,
    "pagadoAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pagos_planilla_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "asistencia_ajustes_userId_fecha_key" ON "asistencia_ajustes"("userId", "fecha");

-- CreateIndex
CREATE UNIQUE INDEX "pagos_planilla_userId_desde_key" ON "pagos_planilla"("userId", "desde");

-- AddForeignKey
ALTER TABLE "empleado_config" ADD CONSTRAINT "empleado_config_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asistencia_ajustes" ADD CONSTRAINT "asistencia_ajustes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asistencia_ajustes" ADD CONSTRAINT "asistencia_ajustes_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_planilla" ADD CONSTRAINT "pagos_planilla_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_planilla" ADD CONSTRAINT "pagos_planilla_pagadoPorId_fkey" FOREIGN KEY ("pagadoPorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
