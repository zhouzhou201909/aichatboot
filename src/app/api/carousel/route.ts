import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import {
  DEFAULT_CAROUSEL_SETTINGS,
  HOME_CAROUSEL_KEY,
  MAX_CAROUSEL_SLIDES,
} from "@/lib/carousel"
import { normalizeCarouselSlides } from "@/lib/carousel-server"

export async function GET() {
  try {
    const config = await prisma.carouselConfig.findUnique({
      where: { key: HOME_CAROUSEL_KEY },
      include: {
        slides: {
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          take: MAX_CAROUSEL_SLIDES,
        },
      },
    })

    const effectiveConfig = config
      ? {
          key: config.key,
          designWidth: config.designWidth,
          designHeight: config.designHeight,
          autoplayMs: config.autoplayMs,
        }
      : DEFAULT_CAROUSEL_SETTINGS

    const { slides, updatedSlides } = await normalizeCarouselSlides(
      config?.slides ?? [],
      effectiveConfig
    )

    if (updatedSlides.length > 0) {
      await Promise.allSettled(
        updatedSlides.map((slide) =>
          prisma.carouselSlide.update({
            where: { id: slide.id },
            data: { imageData: slide.imageData },
          })
        )
      )
    }

    return NextResponse.json(
      {
        config: effectiveConfig,
        slides,
        maxSlides: MAX_CAROUSEL_SLIDES,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=300, stale-while-revalidate=1800",
        },
      }
    )
  } catch (error) {
    console.error("Failed to load carousel data:", error)
    return NextResponse.json({ error: "Failed to load carousel data" }, { status: 500 })
  }
}
