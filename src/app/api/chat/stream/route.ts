import { NextRequest } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { getShanghaiDateKey } from "@/lib/image-generation"
import {
  DAILY_WEB_SEARCH_LIMIT,
  DEFAULT_WEB_SEARCH_COUNT,
  DEFAULT_WEB_SEARCH_CONTENT_SIZE,
  DEFAULT_WEB_SEARCH_ENGINE,
  WEB_SEARCH_API_URL,
} from "@/lib/web-search"

type HistoryMessage = {
  role: string
  content: string
}

type ParsedAttachment = {
  name: string
  mimeType: string
  kind: "image" | "video" | "document"
  dataUrl?: string
  text?: string
}

type WebSearchResultItem = {
  title?: string
  link?: string
  content?: string
  refer?: string
  publish_date?: string
  media?: string
}

const MODEL_NAME = "glm-4.6v-flashx"
const CHAT_COMPLETIONS_URL = "https://open.bigmodel.cn/api/paas/v4/chat/completions"
const FILE_PARSER_SYNC_URL = "https://open.bigmodel.cn/api/paas/v4/files/parser/sync"
const MAX_DOCUMENT_CONTEXT_CHARS = 120000

class DailyWebSearchLimitError extends Error {
  constructor() {
    super("TODAY_WEB_SEARCH_LIMIT_REACHED")
  }
}

const SYSTEM_PROMPTS: Record<string, string> = {
  tool: "你是一名中文多模态工具助理。请仔细理解用户上传的图像内容，优先完成识别、定位、提取和执行建议，并把结论说清楚。",
  multimodal:
    "你是一名中文多模态理解专家。你需要综合图像、视频、文本和解析后的文档内容，完成 OCR、表格解析、信息提取、内容理解和结构化总结。",
  create:
    "你是一名中文图文创作助手。请根据用户上传的图片、文档、PDF 或补充说明，生成结构清晰、图文并茂的文章或报告；需要主动提炼标题、小节、配图说明和重点结论。",
  frontend:
    "你是一名前端实现专家。请根据用户上传的界面截图或设计资料，分析布局、颜色、组件和交互，并输出清晰可实现的前端方案。",
  document:
    "你是一名长文档与长视频分析专家。请支持约 150 页文档或 1 小时视频的理解，提炼关键信息、生成摘要、时间线，并在多份材料之间做对比分析。",
  count:
    "你是一名视觉识别与计数专家。请准确识别用户上传图像中的目标，说明计数依据并给出最终数量。",
}

const DEFAULT_USER_PROMPTS: Record<string, string> = {
  tool: "请分析我上传的内容，并完成对应任务。",
  multimodal: "请综合理解我上传的素材，并完成 OCR、表格解析与内容分析。",
  create: "请根据我上传的素材生成一篇图文并茂的文章或报告。",
  frontend: "请根据我上传的素材生成前端实现方案。",
  document: "请处理我上传的文档或视频，并进行摘要和跨材料对比。",
  count: "请识别并统计图像中的目标。",
}

const FILE_TYPE_MAP: Record<string, string> = {
  pdf: "PDF",
  docx: "DOCX",
  doc: "DOC",
  xls: "XLS",
  xlsx: "XLSX",
  ppt: "PPT",
  pptx: "PPTX",
  csv: "CSV",
  txt: "TXT",
  md: "MD",
  html: "HTML",
  htm: "HTML",
  png: "PNG",
  jpg: "JPG",
  jpeg: "JPEG",
  bmp: "BMP",
  gif: "GIF",
  webp: "WEBP",
  heic: "HEIC",
  tiff: "TIFF",
  tif: "TIFF",
  jp2: "JP2",
}

const getDefaultPrompt = (functionType?: string) =>
  (functionType && DEFAULT_USER_PROMPTS[functionType]) || "请分析我上传的内容。"

const getSystemPrompt = (functionType?: string) =>
  (functionType && SYSTEM_PROMPTS[functionType]) || "你是一名有帮助的中文 AI 助手。请结合用户上传的多模态内容完成分析并给出清晰答案。"

const getParserFileType = (file: File) => {
  const extension = file.name.split(".").pop()?.toLowerCase() || ""
  return FILE_TYPE_MAP[extension] || null
}

const toDataUrl = async (file: File) => {
  const buffer = Buffer.from(await file.arrayBuffer())
  const mimeType = file.type || "application/octet-stream"
  return `data:${mimeType};base64,${buffer.toString("base64")}`
}

const trimDocumentContexts = (documents: ParsedAttachment[]) => {
  if (documents.length === 0) {
    return documents
  }

  const budgetPerDocument = Math.max(12000, Math.floor(MAX_DOCUMENT_CONTEXT_CHARS / documents.length))
  return documents.map((document) => {
    const text = document.text || ""
    if (text.length <= budgetPerDocument) {
      return document
    }

    return {
      ...document,
      text: `${text.slice(0, budgetPerDocument)}\n\n...[文档内容过长，已按上下文长度截断]`,
    }
  })
}

const parseDocument = async (file: File, apiKey: string): Promise<ParsedAttachment> => {
  const fileType = getParserFileType(file)
  if (!fileType) {
    throw new Error(`暂不支持解析文件类型：${file.name}`)
  }

  const parserFormData = new FormData()
  parserFormData.append("file", file, file.name)
  parserFormData.append("tool_type", "prime-sync")
  parserFormData.append("file_type", fileType)
  parserFormData.append("format_type", "text")

  const response = await fetch(FILE_PARSER_SYNC_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: parserFormData,
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`文件解析失败(${file.name})：${errorText}`)
  }

  const result = (await response.json()) as { content?: string | null }

  return {
    name: file.name,
    mimeType: file.type || "application/octet-stream",
    kind: "document",
    text: result.content || "",
  }
}

const prepareAttachments = async (files: File[], apiKey: string) => {
  return Promise.all(
    files.map(async (file): Promise<ParsedAttachment> => {
      if (file.type.startsWith("image/")) {
        return {
          name: file.name,
          mimeType: file.type,
          kind: "image",
          dataUrl: await toDataUrl(file),
        }
      }

      if (file.type.startsWith("video/")) {
        return {
          name: file.name,
          mimeType: file.type,
          kind: "video",
          dataUrl: await toDataUrl(file),
        }
      }

      return parseDocument(file, apiKey)
    })
  )
}

const buildWebSearchContext = (results: WebSearchResultItem[]) => {
  if (results.length === 0) {
    return ""
  }

  return results
    .map((result, index) => {
      const lines = [
        `【搜索结果 ${index + 1}】`,
        `标题：${result.title || "未提供"}`,
        `来源：${result.refer || result.media || "未提供"}`,
        `链接：${result.link || "未提供"}`,
        `发布时间：${result.publish_date || "未提供"}`,
        `摘要：${result.content || "未提供"}`,
      ]

      return lines.join("\n")
    })
    .join("\n\n")
}

const performWebSearch = async (query: string, apiKey: string, userId: string) => {
  const response = await fetch(WEB_SEARCH_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify({
      search_engine: DEFAULT_WEB_SEARCH_ENGINE,
      search_query: query.slice(0, 70),
      count: DEFAULT_WEB_SEARCH_COUNT,
      content_size: DEFAULT_WEB_SEARCH_CONTENT_SIZE,
      user_id: userId,
    }),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(errorText || "联网搜索失败")
  }

  const result = (await response.json()) as {
    search_result?: WebSearchResultItem[]
  }

  return result.search_result || []
}

const buildUserContent = (
  message: string,
  attachments: ParsedAttachment[],
  functionType?: string,
  webSearchContext?: string
) => {
  const content: Array<Record<string, unknown>> = []
  const documents = trimDocumentContexts(attachments.filter((attachment) => attachment.kind === "document"))
  const images = attachments.filter((attachment) => attachment.kind === "image" && attachment.dataUrl)
  const videos = attachments.filter((attachment) => attachment.kind === "video" && attachment.dataUrl)

  images.forEach((attachment) => {
    content.push({
      type: "image_url",
      image_url: {
        url: attachment.dataUrl,
      },
    })
  })

  videos.forEach((attachment) => {
    content.push({
      type: "video_url",
      video_url: {
        url: attachment.dataUrl,
      },
    })
  })

  const textBlocks: string[] = []
  const normalizedMessage = message.trim() || getDefaultPrompt(functionType)
  textBlocks.push(normalizedMessage)

  if (attachments.length > 0) {
    textBlocks.push(
      `本次共上传 ${attachments.length} 个素材：${attachments
        .map((attachment) => `${attachment.name}(${attachment.kind})`)
        .join("、")}`
    )
  }

  if (documents.length > 0) {
    textBlocks.push(
      `以下是已解析的文档内容，请完整吸收并结合其他素材作答：\n\n${documents
        .map((document, index) => `【文档 ${index + 1}：${document.name}】\n${document.text || "文档解析结果为空。"}`)
        .join("\n\n")}`
    )
  }

  if (webSearchContext) {
    textBlocks.push(`以下是刚刚实时联网搜索得到的结果，请优先基于这些结果作答，并在合适时提及来源：\n\n${webSearchContext}`)
  }

  content.push({
    type: "text",
    text: textBlocks.join("\n\n"),
  })

  return content
}

const reserveWebSearchUsage = async (userId: string, usageDate: string) =>
  prisma.$transaction(async (tx) => {
    const usage = await tx.dailyWebSearchUsage.findUnique({
      where: {
        userId_usageDate: {
          userId,
          usageDate,
        },
      },
    })

    if (usage && usage.count >= DAILY_WEB_SEARCH_LIMIT) {
      throw new DailyWebSearchLimitError()
    }

    const nextUsage = usage
      ? await tx.dailyWebSearchUsage.update({
          where: {
            userId_usageDate: {
              userId,
              usageDate,
            },
          },
          data: {
            count: {
              increment: 1,
            },
          },
        })
      : await tx.dailyWebSearchUsage.create({
          data: {
            userId,
            usageDate,
            count: 1,
          },
        })

    return nextUsage.count
  })

const releaseWebSearchUsage = async (userId: string, usageDate: string) => {
  await prisma.dailyWebSearchUsage.updateMany({
    where: {
      userId,
      usageDate,
      count: {
        gt: 0,
      },
    },
    data: {
      count: {
        decrement: 1,
      },
    },
  })
}

const extractStreamContent = (line: string) => {
  if (!line.startsWith("data: ")) {
    return ""
  }

  const payload = line.slice(6)
  if (payload === "[DONE]") {
    return ""
  }

  try {
    const parsed = JSON.parse(payload)
    return parsed.choices?.[0]?.delta?.content || parsed.choices?.[0]?.message?.content || ""
  } catch {
    return ""
  }
}

export async function POST(req: NextRequest) {
  let sessionUserId = ""
  let searchUsageDate = ""
  let shouldReleaseWebSearchUsage = false

  try {
    const session = await auth()

    if (!session) {
      return new Response(JSON.stringify({ error: "未授权" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    }

    const apiKey = process.env.ZHIPU_API_KEY
    if (!apiKey) {
      return new Response(JSON.stringify({ error: "服务端未配置智谱 API Key" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      })
    }

    const contentType = req.headers.get("content-type") || ""
    sessionUserId = session.user.id

    let message = ""
    let chatId: string | null = null
    let functionType: string | undefined
    let searchEnabled = false
    let history: HistoryMessage[] = []
    let attachments: ParsedAttachment[] = []

    if (contentType.includes("application/json")) {
      const payload = (await req.json()) as {
        message?: string
        chatId?: string | null
        functionType?: string
        searchEnabled?: boolean
        history?: HistoryMessage[]
        image?: string
      }

      message = payload.message || ""
      chatId = payload.chatId || null
      functionType = payload.functionType
      searchEnabled = Boolean(payload.searchEnabled)
      history = payload.history || []

      if (payload.image) {
        attachments.push({
          name: "uploaded-image",
          mimeType: payload.image.match(/^data:([^;]+);base64,/)?.[1] || "image/jpeg",
          kind: "image",
          dataUrl: payload.image,
        })
      }
    } else {
      const formData = await req.formData()
      message = String(formData.get("message") || "")

      const chatIdValue = formData.get("chatId")
      const functionTypeValue = formData.get("functionType")
      const searchEnabledValue = formData.get("searchEnabled")
      const historyValue = formData.get("history")
      const uploadedFiles = formData.getAll("attachments").filter((value): value is File => value instanceof File)

      chatId = typeof chatIdValue === "string" ? chatIdValue : null
      functionType = typeof functionTypeValue === "string" ? functionTypeValue : undefined
      searchEnabled = searchEnabledValue === "true"
      history =
        typeof historyValue === "string" && historyValue
          ? (JSON.parse(historyValue) as HistoryMessage[])
          : []
      attachments = await prepareAttachments(uploadedFiles, apiKey)
    }

    if (!message.trim() && attachments.length === 0) {
      return new Response(JSON.stringify({ error: "消息和附件不能同时为空" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    if (searchEnabled && !message.trim()) {
      return new Response(JSON.stringify({ error: "启用联网搜索时请输入要查询的问题" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    let webSearchContext = ""

    if (searchEnabled) {
      searchUsageDate = getShanghaiDateKey()
      await reserveWebSearchUsage(sessionUserId, searchUsageDate)
      shouldReleaseWebSearchUsage = true
      const searchResults = await performWebSearch(message.trim(), apiKey, sessionUserId)
      webSearchContext = buildWebSearchContext(searchResults)
    }

    const userContent = buildUserContent(message, attachments, functionType, webSearchContext)

    const messages = [
      {
        role: "system",
        content: getSystemPrompt(functionType),
      },
      ...history.slice(-10).map((item) => ({
        role: item.role === "USER" ? "user" : "assistant",
        content: item.content,
      })),
      {
        role: "user",
        content: userContent,
      },
    ]

    const response = await fetch(CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        model: MODEL_NAME,
        messages,
        max_tokens: 2048,
        stream: true,
      }),
    })

    if (!response.ok) {
      if (shouldReleaseWebSearchUsage && searchUsageDate) {
        await releaseWebSearchUsage(sessionUserId, searchUsageDate)
      }
      const errorText = await response.text()
      return new Response(JSON.stringify({ error: errorText }), {
        status: response.status,
        headers: { "Content-Type": "application/json" },
      })
    }

    shouldReleaseWebSearchUsage = false

    let assistantMessage = ""

    const stream = new ReadableStream({
      async start(controller) {
        const reader = response.body?.getReader()

        if (!reader) {
          controller.close()
          return
        }

        try {
          while (true) {
            const { done, value } = await reader.read()

            if (done) {
              if (chatId && assistantMessage.trim()) {
                try {
                  await prisma.message.create({
                    data: {
                      content: assistantMessage.trim(),
                      role: "assistant",
                      chatId,
                    },
                  })
                } catch (saveError) {
                  console.error("保存助手消息失败:", saveError)
                }
              }
              break
            }

            const chunk = new TextDecoder().decode(value)
            for (const line of chunk.split("\n")) {
              const content = extractStreamContent(line)
              if (content) {
                assistantMessage += content
              }
            }

            controller.enqueue(value)
          }
        } catch (error) {
          console.error("读取流失败:", error)
        } finally {
          controller.close()
        }
      },
    })

    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Transfer-Encoding": "chunked",
      },
    })
  } catch (error) {
    if (!(error instanceof DailyWebSearchLimitError) && shouldReleaseWebSearchUsage && sessionUserId && searchUsageDate) {
      await releaseWebSearchUsage(sessionUserId, searchUsageDate)
    }

    if (error instanceof DailyWebSearchLimitError) {
      return new Response(
        JSON.stringify({
          error: "今日联网搜索次数已用完，请明天再试",
          limit: DAILY_WEB_SEARCH_LIMIT,
          remaining: 0,
        }),
        {
          status: 429,
          headers: { "Content-Type": "application/json" },
        }
      )
    }

    console.error("聊天流接口错误:", error)
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "服务端错误" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    })
  }
}
