import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import {
  DEFAULT_CAROUSEL_SETTINGS,
  HOME_CAROUSEL_KEY,
  MAX_CAROUSEL_SLIDES,
} from "@/lib/carousel"
import { normalizeCarouselSlides, optimizeCarouselUpload } from "@/lib/carousel-server"

const ensureAdmin = async () => {
  const session = await auth()

  if (!session || session.user.role !== "ADMIN") {
    return null
  }

  return session
}

const ensureCarouselConfig = () =>
  prisma.carouselConfig.upsert({
    where: { key: HOME_CAROUSEL_KEY },
    update: {},
    create: DEFAULT_CAROUSEL_SETTINGS,
  })

export async function GET() {
  try {
    const session = await ensureAdmin()

    if (!session) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const config = await ensureCarouselConfig()
    const slides = await prisma.carouselSlide.findMany({
      where: { configKey: HOME_CAROUSEL_KEY },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      take: MAX_CAROUSEL_SLIDES,
    })

    const { slides: normalizedSlides, updatedSlides } = await normalizeCarouselSlides(slides, config)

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

    return NextResponse.json({ config, slides: normalizedSlides, maxSlides: MAX_CAROUSEL_SLIDES })
  } catch (error) {
    console.error("Failed to load admin carousel data:", error)
    return NextResponse.json({ error: "Failed to load admin carousel data" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await ensureAdmin()

    if (!session) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const existingCount = await prisma.carouselSlide.count({
      where: { configKey: HOME_CAROUSEL_KEY },
    })

    if (existingCount >= MAX_CAROUSEL_SLIDES) {
      return NextResponse.json(
        { error: `Carousel supports up to ${MAX_CAROUSEL_SLIDES} images` },
        { status: 400 }
      )
    }

    const formData = await req.formData()
    const image = formData.get("image")

    if (!(image instanceof File)) {
      return NextResponse.json({ error: "Image file is required" }, { status: 400 })
    }

    if (!image.type.startsWith("image/")) {
      return NextResponse.json({ error: "Only image files are supported" }, { status: 400 })
    }

    const config = await ensureCarouselConfig()
    const dataUrl = await optimizeCarouselUpload(image, config)

    const slide = await prisma.carouselSlide.create({
      data: {
        configKey: HOME_CAROUSEL_KEY,
        imageName: image.name || `slide-${existingCount + 1}`,
        imageData: dataUrl,
        sortOrder: existingCount,
      },
    })

    return NextResponse.json(slide)
  } catch (error) {
    console.error("Failed to upload carousel slide:", error)
    return NextResponse.json({ error: "Failed to upload carousel slide" }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await ensureAdmin()

    if (!session) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const payload = await req.json()
    const designWidth = Number(payload.designWidth)
    const designHeight = Number(payload.designHeight)
    const autoplayMs = Number(payload.autoplayMs)

    if (!Number.isFinite(designWidth) || designWidth <= 0) {
      return NextResponse.json({ error: "Design width must be greater than 0" }, { status: 400 })
    }

    if (!Number.isFinite(designHeight) || designHeight <= 0) {
      return NextResponse.json({ error: "Design height must be greater than 0" }, { status: 400 })
    }

    if (!Number.isFinite(autoplayMs) || autoplayMs < 2000) {
      return NextResponse.json({ error: "Autoplay must be at least 2000 ms" }, { status: 400 })
    }

    const config = await prisma.carouselConfig.upsert({
      where: { key: HOME_CAROUSEL_KEY },
      update: {
        designWidth: Math.round(designWidth),
        designHeight: Math.round(designHeight),
        autoplayMs: Math.round(autoplayMs),
      },
      create: {
        key: HOME_CAROUSEL_KEY,
        designWidth: Math.round(designWidth),
        designHeight: Math.round(designHeight),
        autoplayMs: Math.round(autoplayMs),
      },
    })

    return NextResponse.json(config)
  } catch (error) {
    console.error("Failed to update carousel config:", error)
    return NextResponse.json({ error: "Failed to update carousel config" }, { status: 500 })
  }
}
