import "server-only"

import sharp from "sharp"

type CarouselSizing = {
  designWidth: number
  designHeight: number
}

type CarouselSlideLike = {
  id: string
  imageData: string
}

type OptimizedCarouselSlide<T extends CarouselSlideLike> = T & {
  wasOptimized: boolean
}

const DATA_URL_PATTERN = /^data:(.+?);base64,([\s\S]+)$/
const MAX_CAROUSEL_WIDTH = 2400
const MAX_CAROUSEL_HEIGHT = 1200
const TARGET_WEBP_QUALITY = 82
const LARGE_DATA_URL_THRESHOLD = 750_000

const getSafeDimensions = (config: CarouselSizing) => ({
  width: Math.min(MAX_CAROUSEL_WIDTH, Math.max(1, Math.round(config.designWidth || 1600))),
  height: Math.min(MAX_CAROUSEL_HEIGHT, Math.max(1, Math.round(config.designHeight || 320))),
})

const toWebpDataUrl = (buffer: Buffer) => `data:image/webp;base64,${buffer.toString("base64")}`

const optimizeCarouselBuffer = async (buffer: Buffer, config: CarouselSizing) => {
  const { width, height } = getSafeDimensions(config)

  return sharp(buffer)
    .rotate()
    .resize({
      width,
      height,
      fit: "contain",
      withoutEnlargement: true,
      background: {
        r: 255,
        g: 255,
        b: 255,
        alpha: 0,
      },
    })
    .webp({
      quality: TARGET_WEBP_QUALITY,
      effort: 4,
    })
    .toBuffer()
}

const parseDataUrl = (dataUrl: string) => {
  const match = DATA_URL_PATTERN.exec(dataUrl)
  if (!match) {
    return null
  }

  return {
    mimeType: match[1],
    buffer: Buffer.from(match[2], "base64"),
  }
}

const shouldOptimizeDataUrl = (dataUrl: string) =>
  dataUrl.length > LARGE_DATA_URL_THRESHOLD || !dataUrl.startsWith("data:image/webp;base64,")

export const optimizeCarouselUpload = async (file: File, config: CarouselSizing) => {
  const buffer = Buffer.from(await file.arrayBuffer())
  const optimized = await optimizeCarouselBuffer(buffer, config)

  return toWebpDataUrl(optimized)
}

export const optimizeCarouselDataUrl = async (dataUrl: string, config: CarouselSizing) => {
  const parsed = parseDataUrl(dataUrl)
  if (!parsed) {
    return dataUrl
  }

  const optimized = await optimizeCarouselBuffer(parsed.buffer, config)
  const nextDataUrl = toWebpDataUrl(optimized)

  return nextDataUrl.length < dataUrl.length ? nextDataUrl : dataUrl
}

export const normalizeCarouselSlides = async <T extends CarouselSlideLike>(
  slides: T[],
  config: CarouselSizing
) => {
  const nextSlides: OptimizedCarouselSlide<T>[] = []
  const updatedSlides: Array<{ id: string; imageData: string }> = []

  for (const slide of slides) {
    if (!shouldOptimizeDataUrl(slide.imageData)) {
      nextSlides.push({
        ...slide,
        wasOptimized: false,
      })
      continue
    }

    try {
      const optimizedImageData = await optimizeCarouselDataUrl(slide.imageData, config)
      const wasOptimized = optimizedImageData !== slide.imageData

      nextSlides.push({
        ...slide,
        imageData: optimizedImageData,
        wasOptimized,
      })

      if (wasOptimized) {
        updatedSlides.push({
          id: slide.id,
          imageData: optimizedImageData,
        })
      }
    } catch (error) {
      console.error(`Failed to optimize carousel slide ${slide.id}:`, error)
      nextSlides.push({
        ...slide,
        wasOptimized: false,
      })
    }
  }

  return {
    slides: nextSlides,
    updatedSlides,
  }
}
