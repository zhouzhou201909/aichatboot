export const DAILY_IMAGE_GENERATION_LIMIT = 3
export const IMAGE_GENERATION_API_URL = "https://open.bigmodel.cn/api/paas/v4/images/generations"
export const IMAGE_GENERATION_MODEL = "glm-image"
export const IMAGE_GENERATION_SIZE = "1024x1024"

export const getShanghaiDateKey = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
  }).format(date)
