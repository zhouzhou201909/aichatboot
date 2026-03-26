import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { HOME_CAROUSEL_KEY } from "@/lib/carousel"

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ slideId: string }> }
) {
  try {
    const session = await auth()

    if (!session || session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const { slideId } = await params

    await prisma.carouselSlide.delete({
      where: { id: slideId },
    })

    const remainingSlides = await prisma.carouselSlide.findMany({
      where: { configKey: HOME_CAROUSEL_KEY },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    })

    await prisma.$transaction(
      remainingSlides.map((slide, index) =>
        prisma.carouselSlide.update({
          where: { id: slide.id },
          data: { sortOrder: index },
        })
      )
    )

    return NextResponse.json({ message: "Deleted" })
  } catch (error) {
    console.error("Failed to delete carousel slide:", error)
    return NextResponse.json({ error: "Failed to delete carousel slide" }, { status: 500 })
  }
}
