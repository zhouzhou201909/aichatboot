"use client"

import { useState, useEffect, useRef } from "react"
import { useSession, signOut } from "next-auth/react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { DEFAULT_CAROUSEL_SETTINGS } from "@/lib/carousel"
import { DAILY_IMAGE_GENERATION_LIMIT } from "@/lib/image-generation"
import { DAILY_WEB_SEARCH_LIMIT } from "@/lib/web-search"
import { Upload, X, Image, FileText, Code, Video, Eye, Bot, Menu, Search } from "lucide-react"

type AttachmentKind = "image" | "video" | "document"

interface Attachment {
  id: string
  name: string
  kind: AttachmentKind
  mimeType: string
  previewUrl?: string
  file?: File
}

interface Message {
  id: string
  content: string
  role: "USER" | "ASSISTANT" | "user" | "assistant"
  createdAt: Date
  attachments?: Attachment[]
}

interface Chat {
  id: string
  title: string
  createdAt: Date
}

interface CarouselConfig {
  key: string
  designWidth: number
  designHeight: number
  autoplayMs: number
}

interface CarouselSlide {
  id: string
  imageName: string
  imageData: string
  sortOrder: number
}

interface ImageGenerationQuota {
  limit: number
  usedToday: number
  remaining: number
}

const DEFAULT_IMAGE_GENERATION_QUOTA: ImageGenerationQuota = {
  limit: DAILY_IMAGE_GENERATION_LIMIT,
  usedToday: 0,
  remaining: DAILY_IMAGE_GENERATION_LIMIT,
}

interface WebSearchQuota {
  limit: number
  usedToday: number
  remaining: number
}

const DEFAULT_WEB_SEARCH_QUOTA: WebSearchQuota = {
  limit: DAILY_WEB_SEARCH_LIMIT,
  usedToday: 0,
  remaining: DAILY_WEB_SEARCH_LIMIT,
}

interface CarouselCachePayload {
  savedAt: number
  config: CarouselConfig
  slides: CarouselSlide[]
}

const CAROUSEL_CACHE_KEY = "chatbot-home-carousel-cache-v1"
const CAROUSEL_CACHE_TTL_MS = 1000 * 60 * 30

const DEFAULT_PROMPTS: Record<string, string> = {
  tool: "请分析我上传的图片，并结合需要的工具完成任务。",
  multimodal: "请综合理解我上传的图像、视频、文本或文件，完成 OCR、表格解析和内容分析。",
  create: "请根据我上传的素材生成一篇图文并茂的文章或报告。",
  frontend: "请根据我上传的界面截图生成对应的前端实现代码。",
  document: "请处理我上传的长文档或视频，提炼重点并进行跨文档对比分析。",
  count: "请识别图片中的目标并给出准确计数。",
}

const STREAMING_PLACEHOLDERS: Record<string, string> = {
  tool: "正在分析图片并规划工具调用...",
  multimodal: "正在综合理解你上传的多模态素材...",
  create: "正在整理素材并生成图文内容...",
  frontend: "正在分析界面截图并生成前端实现代码...",
  document: "正在解析长文档或视频内容...",
  count: "正在识别目标并统计数量...",
}

const ACCEPT_TYPES: Record<string, string> = {
  tool: "image/*",
  multimodal: "image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.ppt,.pptx",
  create: "image/*,.pdf,.doc,.docx,.ppt,.pptx,.txt,.md",
  frontend: "image/*",
  document: "video/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.ppt,.pptx",
  count: "image/*",
}

const MULTI_UPLOAD_FUNCTIONS = new Set(["multimodal", "document"])

const readFileAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

const getAttachmentKind = (file: File): AttachmentKind => {
  if (file.type.startsWith("image/")) {
    return "image"
  }

  if (file.type.startsWith("video/")) {
    return "video"
  }

  return "document"
}

const sanitizeAttachments = (attachments: Attachment[]) =>
  attachments.map(({ id, name, kind, mimeType, previewUrl }) => ({
    id,
    name,
    kind,
    mimeType,
    previewUrl,
  }))

const serializeAttachmentsForStorage = (attachments: Attachment[]) =>
  attachments.map(({ id, name, kind, mimeType, previewUrl }) => ({
    id,
    name,
    kind,
    mimeType,
    // Keep image previews for history restore. For video/doc, persist light metadata only.
    previewUrl: kind === "image" ? previewUrl : undefined,
  }))

const normalizeMessageAttachments = (value: unknown): Attachment[] => {
  if (!Array.isArray(value)) {
    return []
  }

  return value
    .map((item): Attachment | null => {
      if (!item || typeof item !== "object") {
        return null
      }

      const candidate = item as Record<string, unknown>
      if (
        typeof candidate.id !== "string" ||
        typeof candidate.name !== "string" ||
        typeof candidate.kind !== "string" ||
        typeof candidate.mimeType !== "string"
      ) {
        return null
      }

      return {
        id: candidate.id,
        name: candidate.name,
        kind: candidate.kind as AttachmentKind,
        mimeType: candidate.mimeType,
        ...(typeof candidate.previewUrl === "string" ? { previewUrl: candidate.previewUrl } : {}),
      }
    })
    .filter((item): item is Attachment => item !== null)
}

const getStreamingPlaceholder = (functionType?: string) =>
  (functionType && STREAMING_PLACEHOLDERS[functionType]) || "正在分析并生成结果..."

const isValidCarouselSlide = (value: unknown): value is CarouselSlide => {
  if (!value || typeof value !== "object") {
    return false
  }

  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === "string" &&
    typeof candidate.imageName === "string" &&
    typeof candidate.imageData === "string" &&
    typeof candidate.sortOrder === "number"
  )
}

const isValidCarouselConfig = (value: unknown): value is CarouselConfig => {
  if (!value || typeof value !== "object") {
    return false
  }

  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.key === "string" &&
    typeof candidate.designWidth === "number" &&
    typeof candidate.designHeight === "number" &&
    typeof candidate.autoplayMs === "number"
  )
}

const readCarouselCache = (): CarouselCachePayload | null => {
  if (typeof window === "undefined") {
    return null
  }

  try {
    const rawValue = window.localStorage.getItem(CAROUSEL_CACHE_KEY)
    if (!rawValue) {
      return null
    }

    const parsed = JSON.parse(rawValue) as Partial<CarouselCachePayload>
    if (
      typeof parsed.savedAt !== "number" ||
      !isValidCarouselConfig(parsed.config) ||
      !Array.isArray(parsed.slides) ||
      !parsed.slides.every(isValidCarouselSlide)
    ) {
      return null
    }

    return {
      savedAt: parsed.savedAt,
      config: parsed.config,
      slides: parsed.slides,
    }
  } catch (error) {
    console.error("Failed to read carousel cache:", error)
    return null
  }
}

const writeCarouselCache = (config: CarouselConfig, slides: CarouselSlide[]) => {
  if (typeof window === "undefined") {
    return
  }

  try {
    const payload: CarouselCachePayload = {
      savedAt: Date.now(),
      config,
      slides,
    }

    window.localStorage.setItem(CAROUSEL_CACHE_KEY, JSON.stringify(payload))
  } catch (error) {
    console.error("Failed to write carousel cache:", error)
  }
}

const clearCarouselCache = () => {
  if (typeof window === "undefined") {
    return
  }

  try {
    window.localStorage.removeItem(CAROUSEL_CACHE_KEY)
  } catch (error) {
    console.error("Failed to clear carousel cache:", error)
  }
}

export default function Home() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const [chats, setChats] = useState<Chat[]>([])
  const [currentChatId, setCurrentChatId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [isStreaming, setIsStreaming] = useState(false)
  const [uploadedAttachments, setUploadedAttachments] = useState<Attachment[]>([])
  const [uploadedImage, setUploadedImage] = useState<string | null>(null)
  const [selectedFunction, setSelectedFunction] = useState<string | null>(null)
  const [showUploadMenu, setShowUploadMenu] = useState(false)
  const [showCreateMenu, setShowCreateMenu] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [chatSearchQuery, setChatSearchQuery] = useState("")
  const [carouselConfig, setCarouselConfig] = useState<CarouselConfig>(DEFAULT_CAROUSEL_SETTINGS)
  const [carouselSlides, setCarouselSlides] = useState<CarouselSlide[]>([])
  const [activeCarouselIndex, setActiveCarouselIndex] = useState(0)
  const [carouselPreviewOpen, setCarouselPreviewOpen] = useState(false)
  const [imageGenerationEnabled, setImageGenerationEnabled] = useState(false)
  const [imageGenerationQuota, setImageGenerationQuota] = useState<ImageGenerationQuota>(DEFAULT_IMAGE_GENERATION_QUOTA)
  const [webSearchEnabled, setWebSearchEnabled] = useState(false)
  const [webSearchQuota, setWebSearchQuota] = useState<WebSearchQuota>(DEFAULT_WEB_SEARCH_QUOTA)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const applyCarouselData = (config?: CarouselConfig, slides?: CarouselSlide[]) => {
    setCarouselConfig(config ?? DEFAULT_CAROUSEL_SETTINGS)
    setCarouselSlides(slides ?? [])
    setActiveCarouselIndex(0)
  }

  const hydrateCarouselFromCache = (mode: "fresh" | "any" = "any") => {
    const cached = readCarouselCache()
    if (!cached || cached.slides.length === 0) {
      return false
    }

    if (mode === "fresh" && Date.now() - cached.savedAt > CAROUSEL_CACHE_TTL_MS) {
      return false
    }

    applyCarouselData(cached.config, cached.slides)
    return true
  }

  const handleSignOut = async () => {
    try {
      await signOut({ redirect: false })
    } catch (error) {
      console.error("Failed to sign out:", error)
    } finally {
      if (typeof window !== "undefined") {
        window.location.assign(new URL("/login", window.location.origin).toString())
        return
      }

      router.replace("/login")
    }
  }

  const buildAttachment = async (file: File): Promise<Attachment> => {
    const kind = getAttachmentKind(file)

    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: file.name,
      kind,
      mimeType: file.type || "application/octet-stream",
      previewUrl: kind === "document" ? undefined : await readFileAsDataUrl(file),
      file,
    }
  }

  const addAttachments = async (files: FileList | File[], mode: "replace" | "append" = "replace") => {
    const nextFiles = Array.from(files)
    if (nextFiles.length === 0) {
      return
    }

    const nextAttachments = await Promise.all(nextFiles.map(buildAttachment))
    setUploadedAttachments((prev) => (mode === "append" ? [...prev, ...nextAttachments] : nextAttachments))
    setUploadedImage(nextAttachments.find((attachment) => attachment.kind === "image")?.previewUrl || null)
  }

  const openFilePicker = (funcId: string, mode: "replace" | "append" = "replace") => {
    const picker = document.createElement("input")
    picker.type = "file"
    picker.accept = ACCEPT_TYPES[funcId] || "*/*"
    picker.multiple = MULTI_UPLOAD_FUNCTIONS.has(funcId)
    picker.onchange = async (event) => {
      const files = (event.target as HTMLInputElement).files
      if (!files || files.length === 0) {
        return
      }

      await addAttachments(files, mode)
    }
    picker.click()
  }

  const removeAttachment = (attachmentId: string) => {
    setUploadedAttachments((prev) => {
      const nextAttachments = prev.filter((attachment) => attachment.id !== attachmentId)
      setUploadedImage(nextAttachments.find((attachment) => attachment.kind === "image")?.previewUrl || null)
      return nextAttachments
    })
  }

  const clearUploadedDrafts = () => {
    setUploadedAttachments([])
    setUploadedImage(null)
  }

  const disableImageGenerationMode = () => {
    setImageGenerationEnabled(false)
  }

  const disableWebSearchMode = () => {
    setWebSearchEnabled(false)
  }

  const toggleImageGenerationMode = () => {
    if (isLoading) {
      return
    }

    if (!imageGenerationEnabled && imageGenerationQuota.remaining <= 0) {
      alert("今日生图次数已用完，请明天再试")
      return
    }

    setImageGenerationEnabled((prev) => {
      const nextEnabled = !prev

      if (nextEnabled) {
        setWebSearchEnabled(false)
        setSelectedFunction(null)
        setShowUploadMenu(false)
        setShowCreateMenu(false)
        clearUploadedDrafts()
      }

      return nextEnabled
    })
  }

  const toggleWebSearchMode = () => {
    if (isLoading) {
      return
    }

    if (!webSearchEnabled && webSearchQuota.remaining <= 0) {
      alert("今日联网搜索次数已用完，请明天再试")
      return
    }

    setWebSearchEnabled((prev) => {
      const nextEnabled = !prev

      if (nextEnabled) {
        disableImageGenerationMode()
      }

      return nextEnabled
    })
  }

  // 处理图文创作的选择
  const handleCreateSelect = (option: 'image' | 'theme') => {
    disableImageGenerationMode()
    setShowCreateMenu(false)
    setSelectedFunction('create')

    if (option === 'image') {
      // 上传图片
      setInput("请上传图片，我会根据图片内容生成图文并茂的文章")
      setInput(DEFAULT_PROMPTS.create)
      openFilePicker("create")
      return
    } else {
      // 输入主题
      setInput("请输入主题，我将生成图文并茂的文章")
    }
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    disableImageGenerationMode()

    if (e.target.files && e.target.files.length > 0) {
      await addAttachments(e.target.files)
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
  }

  const removeImage = () => {
    clearUploadedDrafts()
  }

  const uploadFunctions = [
    { id: "tool", label: "工具调用", desc: "看懂图像后，自主调用外部工具实现感知→执行闭环", icon: Image },
    { id: "multimodal", label: "多模态理解", desc: "支持图像/视频/文本/文件输入，完成OCR/表格解析等", icon: FileText },
    { id: "create", label: "图文创作", desc: "根据文档或主题自动生成图文并茂的文章/报告", icon: Code },
    { id: "frontend", label: "前端开发", desc: "UI截图转HTML/CSS，支持自然语言圈选修改页面", icon: Video },
    { id: "document", label: "长文档处理", desc: "一次处理约150页文档或1小时视频，跨文档对比", icon: Eye },
    { id: "count", label: "物体识别", desc: "在复杂画面中精准识别并统计特定目标个数", icon: Image },
  ]

  const handleFunctionClick = (funcId: string) => {
    disableImageGenerationMode()
    console.log("点击功能:", funcId)
    setShowUploadMenu(false)
    setShowCreateMenu(false)

    // 第三个功能图文创作：弹出选择菜单
    if (funcId === 'create') {
      setShowCreateMenu(true)
      return
    }

    setSelectedFunction(funcId)
    setUploadedAttachments([])
    setUploadedImage(null)
    setInput(DEFAULT_PROMPTS[funcId] || "请输入内容。")
    openFilePicker(funcId)
    return

    // 1. 工具调用 - 只能上传图片
    // 2. 多模态理解 - 可以上传所有类型文件
    // 3. 图文创作 - 只能上传文档或输入主题
    // 4. 前端开发 - 只能上传图片
    // 5. 长文档处理 - 只能上传文档
    // 6. 物体识别 - 只能上传图片

    let acceptType = '*/*'
    let defaultPrompt = "请输入内容"

    switch (funcId) {
      case 'tool':
        // 工具调用 - 只能上传图片
        acceptType = 'image/*'
        defaultPrompt = "请上传图片，我会分析图像并调用工具完成任务"
        break
      case 'multimodal':
        // 多模态理解 - 可以上传所有类型文件
        acceptType = '*/*'
        defaultPrompt = "请上传文件（图片/文档/视频），我会分析内容"
        break
      case 'create':
        // 图文创作 - 只能上传文档或输入主题
        acceptType = '.pdf,.doc,.docx,.txt'
        defaultPrompt = "请上传文档或直接输入主题，我将生成图文内容"
        break
      case 'frontend':
        // 前端开发 - 只能上传图片
        acceptType = 'image/*'
        defaultPrompt = "请上传UI截图，我会生成HTML/CSS代码"
        break
      case 'document':
        // 长文档处理 - 只能上传文档
        acceptType = '.pdf,.doc,.docx,.txt'
        defaultPrompt = "请上传文档（PDF/Word/TXT），我会分析内容"
        break
      case 'count':
        // 物体识别 - 只能上传图片
        acceptType = 'image/*'
        defaultPrompt = "请上传图片，我会识别并统计目标数量"
        break
    }

    // 设置输入框的提示
    setInput(defaultPrompt)

    const input = document.createElement('input')
    input.type = 'file'
    input.accept = acceptType
    // 允许选择多个文件（多模态理解）
    if (funcId === 'multimodal') {
      input.multiple = true
    }

    input.onchange = (e: any) => {
      const files = e.target.files
      if (!files || files.length === 0) return

      // 读取第一个文件
      const file = files[0]
      const reader = new FileReader()
      reader.onload = (event) => {
        const fileData = event.target?.result as string
        setUploadedImage(fileData)
      }
      reader.readAsDataURL(file)
    }

    input.click()
  }

  const buildStreamFormData = (userMessage: string, chatId: string | null, functionType?: string) => {
    const formData = new FormData()
    formData.append("message", userMessage)
    formData.append("history", JSON.stringify(messages.map((message) => ({ role: message.role, content: message.content }))))
    formData.append("searchEnabled", String(webSearchEnabled))

    if (chatId) {
      formData.append("chatId", chatId)
    }

    if (functionType) {
      formData.append("functionType", functionType)
    }

    uploadedAttachments.forEach((attachment) => {
      if (attachment.file) {
        formData.append("attachments", attachment.file, attachment.name)
      }
    })

    return formData
  }

  const createUserDraftMessage = (userMessage: string): Message => ({
    id: Date.now().toString(),
    content: userMessage,
    role: "USER",
    createdAt: new Date(),
    attachments: sanitizeAttachments(uploadedAttachments),
  })

  const handleFunctionSend = async () => {
    if (!selectedFunction || (!input.trim() && uploadedAttachments.length === 0)) return

    setIsLoading(true)
    setIsStreaming(true)

    const funcType = selectedFunction
    const usedWebSearch = webSearchEnabled
    const userMessage = input.trim() || DEFAULT_PROMPTS[funcType] || "请分析我上传的内容。"

    const attachmentsForStorage = serializeAttachmentsForStorage(uploadedAttachments)
    const tempUserMessage = createUserDraftMessage(userMessage)
    setMessages((prev) => [...prev, tempUserMessage])

    const tempAssistantMessage: Message = {
      id: (Date.now() + 1).toString(),
      content: "",
      role: "ASSISTANT",
      createdAt: new Date(),
    }
    setMessages((prev) => [...prev, tempAssistantMessage])

    try {
      let chatId = currentChatId
      if (!chatId) {
        const createRes = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: userMessage, attachments: attachmentsForStorage }),
        })
        if (createRes.ok) {
          const data = await createRes.json()
          chatId = data.chatId
          setCurrentChatId(chatId)
          fetchChats()
        }
      } else {
        // 已存在的 chat，也需要保存用户消息到数据库
        await fetch(`/api/chat/${chatId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: userMessage, role: "USER", attachments: attachmentsForStorage }),
        })
      }

      const response = await fetch("/api/chat/stream", {
        method: "POST",
        body: buildStreamFormData(userMessage, chatId, funcType),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        const errorMsg = errorData.error || "请求失败"
        if (typeof errorData.remaining === "number") {
          const nextRemaining = Math.max(0, Number(errorData.remaining) || 0)
          setWebSearchQuota((prev) => ({
            limit: Number(errorData.limit) || prev.limit,
            usedToday: Math.max(0, (Number(errorData.limit) || prev.limit) - nextRemaining),
            remaining: nextRemaining,
          }))
          if (nextRemaining === 0) {
            setWebSearchEnabled(false)
          }
        }
        console.error("API错误:", errorMsg)
        alert("错误: " + errorMsg)
        setIsLoading(false)
        setIsStreaming(false)
        return
      }

      const reader = response.body?.getReader()
      const decoder = new TextDecoder()

      if (!reader) {
        throw new Error("无法读取响应")
      }

      let assistantContent = ""
      let sawReasoning = false

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        const chunk = decoder.decode(value)
        const lines = chunk.split("\n")
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.slice(6))
              if (data.choices?.[0]?.delta?.content) {
                assistantContent += data.choices[0].delta.content
              }
              if (data.choices?.[0]?.delta?.reasoning_content) {
                sawReasoning = true
              }
            } catch {
              // 忽略解析错误
            }
          }
        }

        setMessages((prev) => {
          const newMessages = [...prev]
          const lastMsg = newMessages[newMessages.length - 1]
          if (lastMsg && lastMsg.role.toUpperCase() === "ASSISTANT") {
            lastMsg.content = assistantContent || (sawReasoning ? getStreamingPlaceholder(funcType) : "")
          }
          return newMessages
        })
      }

      // 助手消息已在 stream/route.ts 中保存到数据库，此处不再重复保存
      // if (chatId && assistantContent.trim()) {
      //   await fetch(`/api/chat/${chatId}`, {
      //     method: "POST",
      //     headers: { "Content-Type": "application/json" },
      //     body: JSON.stringify({ content: assistantContent.trim() }),
      //   })
      // }
    } catch (error) {
      console.error("发送消息失败:", error)
    } finally {
      if (usedWebSearch) {
        fetchWebSearchQuota()
      }
      setIsLoading(false)
      setIsStreaming(false)
      setUploadedAttachments([])
      setUploadedImage(null)
      setSelectedFunction(null)
      setInput("")
    }
  }


  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login")
    } else if (status === "authenticated") {
      fetchChats()
      fetchCarousel()
      fetchImageGenerationQuota()
      fetchWebSearchQuota()
    }
  }, [status, router])

  useEffect(() => {
    const viewport = scrollRef.current?.parentElement

    if (messages.length === 0) {
      viewport?.scrollTo({ top: 0, behavior: "smooth" })
      return
    }

    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages])

  useEffect(() => {
    if (messages.length !== 0 || carouselSlides.length <= 1) {
      return
    }

    const intervalId = window.setInterval(() => {
      setActiveCarouselIndex((prev) => (prev + 1) % carouselSlides.length)
    }, Math.max(carouselConfig.autoplayMs, 2000))

    return () => window.clearInterval(intervalId)
  }, [messages.length, carouselSlides.length, carouselConfig.autoplayMs])

  useEffect(() => {
    if (carouselSlides.length === 0) {
      setActiveCarouselIndex(0)
      setCarouselPreviewOpen(false)
      return
    }

    if (activeCarouselIndex >= carouselSlides.length) {
      setActiveCarouselIndex(0)
    }
  }, [activeCarouselIndex, carouselSlides.length])

  const fetchChats = async () => {
    try {
      const res = await fetch("/api/chats")
      if (res.ok) {
        const data = await res.json()
        setChats(data)
      }
    } catch (error) {
      console.error("获取聊天列表失败:", error)
    }
  }

  const fetchCarousel = async () => {
    const hasFreshCache = hydrateCarouselFromCache("fresh")
    if (!hasFreshCache) {
      hydrateCarouselFromCache("any")
    }

    try {
      const res = await fetch("/api/carousel")
      if (res.ok) {
        const data = await res.json()
        const nextConfig = data.config ?? DEFAULT_CAROUSEL_SETTINGS
        const nextSlides = Array.isArray(data.slides) ? data.slides : []
        applyCarouselData(nextConfig, nextSlides)
        if (nextSlides.length > 0) {
          writeCarouselCache(nextConfig, nextSlides)
        } else {
          clearCarouselCache()
        }
      }
    } catch (error) {
      console.error("Failed to load carousel:", error)
    }
  }

  const fetchImageGenerationQuota = async () => {
    try {
      const res = await fetch("/api/image-generation")
      if (res.ok) {
        const data = await res.json()
        setImageGenerationQuota({
          limit: Number(data.limit) || DAILY_IMAGE_GENERATION_LIMIT,
          usedToday: Number(data.usedToday) || 0,
          remaining: Math.max(0, Number(data.remaining) || 0),
        })
      }
    } catch (error) {
      console.error("Failed to load image generation quota:", error)
    }
  }

  const fetchWebSearchQuota = async () => {
    try {
      const res = await fetch("/api/web-search")
      if (res.ok) {
        const data = await res.json()
        const nextRemaining = Math.max(0, Number(data.remaining) || 0)
        setWebSearchQuota({
          limit: Number(data.limit) || DAILY_WEB_SEARCH_LIMIT,
          usedToday: Number(data.usedToday) || 0,
          remaining: nextRemaining,
        })
        if (nextRemaining === 0) {
          setWebSearchEnabled(false)
        }
      }
    } catch (error) {
      console.error("Failed to load web search quota:", error)
    }
  }

  const fetchMessages = async (chatId: string) => {
    try {
      const res = await fetch(`/api/chat/${chatId}`)
      if (res.ok) {
        const data = await res.json()
        // 将角色统一转为大写，确保类型匹配
        const formattedData = data.map((msg: any) => ({
          ...msg,
          role: msg.role.toUpperCase(),
          attachments: normalizeMessageAttachments(msg.attachments),
        }))
        setMessages(formattedData)
      }
    } catch (error) {
      console.error("获取消息失败:", error)
    }
  }

  const createNewChat = () => {
    setCurrentChatId(null)
    setMessages([])
    setInput("")
    clearUploadedDrafts()
    setSelectedFunction(null)
    setShowUploadMenu(false)
    setShowCreateMenu(false)
    disableImageGenerationMode()
    setActiveCarouselIndex(0)
  }

  const selectChat = (chatId: string) => {
    disableImageGenerationMode()
    setSelectedFunction(null)
    setShowUploadMenu(false)
    setShowCreateMenu(false)
    clearUploadedDrafts()
    setCurrentChatId(chatId)
    fetchMessages(chatId)
  }

  const deleteChat = async (chatId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!confirm("确定删除这个对话吗？")) return

    try {
      const res = await fetch(`/api/chat/${chatId}`, { method: "DELETE" })
      if (res.ok) {
        fetchChats()
        if (currentChatId === chatId) {
          createNewChat()
        }
      }
    } catch (error) {
      console.error("删除失败:", error)
    }
  }

  const generateImage = async () => {
    if (!input.trim() || isLoading) return

    const prompt = input.trim()
    setInput("")
    setIsLoading(true)
    setIsStreaming(false)

    const tempUserMessage: Message = {
      id: Date.now().toString(),
      content: prompt,
      role: "USER",
      createdAt: new Date(),
    }
    setMessages((prev) => [...prev, tempUserMessage])

    const tempAssistantMessage: Message = {
      id: (Date.now() + 1).toString(),
      content: "正在根据你的描述生成图片...",
      role: "ASSISTANT",
      createdAt: new Date(),
    }
    setMessages((prev) => [...prev, tempAssistantMessage])

    try {
      const response = await fetch("/api/image-generation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          chatId: currentChatId,
        }),
      })

      const data = await response.json().catch(() => ({}))

      if (!response.ok) {
        if (typeof data.remaining === "number") {
          if (Math.max(0, data.remaining) === 0) {
            setImageGenerationEnabled(false)
          }
          setImageGenerationQuota((prev) => ({
            limit: typeof data.limit === "number" ? data.limit : prev.limit,
            usedToday: Math.max(0, (typeof data.limit === "number" ? data.limit : prev.limit) - data.remaining),
            remaining: Math.max(0, data.remaining),
          }))
        } else {
          fetchImageGenerationQuota()
        }

        throw new Error(data.error || "生图失败，请稍后重试")
      }

      const nextRemaining = Math.max(0, Number(data.remaining) || 0)
      setImageGenerationQuota({
        limit: Number(data.limit) || DAILY_IMAGE_GENERATION_LIMIT,
        usedToday: Number(data.usedToday) || 0,
        remaining: nextRemaining,
      })

      if (nextRemaining === 0) {
        setImageGenerationEnabled(false)
      }

      if (data.chatId) {
        setCurrentChatId(data.chatId)
      }

      setMessages((prev) => {
        const nextMessages = [...prev]
        const lastMsg = nextMessages[nextMessages.length - 1]
        if (lastMsg && lastMsg.role.toUpperCase() === "ASSISTANT") {
          lastMsg.content = data.assistantContent || "已根据你的描述生成图片。"
          lastMsg.attachments = data.imageUrl
            ? [
                {
                  id: `generated-${Date.now()}`,
                  name: "generated-image.png",
                  kind: "image",
                  mimeType: "image/png",
                  previewUrl: data.imageUrl,
                },
              ]
            : []
        }
        return nextMessages
      })

      fetchChats()
    } catch (error) {
      console.error("生图失败:", error)
      setMessages((prev) => {
        const nextMessages = [...prev]
        const lastMsg = nextMessages[nextMessages.length - 1]
        if (lastMsg && lastMsg.role.toUpperCase() === "ASSISTANT") {
          lastMsg.content = error instanceof Error ? error.message : "生图失败，请稍后重试"
        }
        return nextMessages
      })
    } finally {
      setIsLoading(false)
    }
  }

  const sendMessage = async () => {
    if ((!input.trim() && uploadedAttachments.length === 0) || isLoading) return

    const usedWebSearch = webSearchEnabled
    const userMessage = input.trim() || "请分析我上传的内容。"
    setInput("")
    setIsLoading(true)
    setIsStreaming(true)

    // 添加用户消息到 UI
    const attachmentsForStorage = serializeAttachmentsForStorage(uploadedAttachments)
    const tempUserMessage = createUserDraftMessage(userMessage)
    setMessages((prev) => [...prev, tempUserMessage])

    // 添加空的助手消息用于流式输出
    const tempAssistantMessage: Message = {
      id: (Date.now() + 1).toString(),
      content: "",
      role: "ASSISTANT",
      createdAt: new Date(),
    }
    setMessages((prev) => [...prev, tempAssistantMessage])

    try {
      // 创建或获取 chatId
      let chatId = currentChatId
      if (!chatId) {
        const createRes = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: userMessage, attachments: attachmentsForStorage }),
        })
        if (createRes.ok) {
          const data = await createRes.json()
          chatId = data.chatId
          setCurrentChatId(chatId)
          fetchChats()
        }
      } else {
        // 已存在的 chat，也需要保存用户消息到数据库
        await fetch(`/api/chat/${chatId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: userMessage, role: "USER", attachments: attachmentsForStorage }),
        })
      }

      // 调用流式 AI API
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        body: buildStreamFormData(userMessage, chatId),
      })

      // 发送成功后清除上传的图片
      setUploadedAttachments([])
      setUploadedImage(null)

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        const errorMsg = errorData.error || "请求失败"
        if (typeof errorData.remaining === "number") {
          const nextRemaining = Math.max(0, Number(errorData.remaining) || 0)
          setWebSearchQuota((prev) => ({
            limit: Number(errorData.limit) || prev.limit,
            usedToday: Math.max(0, (Number(errorData.limit) || prev.limit) - nextRemaining),
            remaining: nextRemaining,
          }))
          if (nextRemaining === 0) {
            setWebSearchEnabled(false)
          }
        }
        console.error("API错误:", errorMsg)
        alert("错误: " + errorMsg)
        setIsLoading(false)
        setIsStreaming(false)
        return
      }

      const reader = response.body?.getReader()
      const decoder = new TextDecoder()

      if (!reader) {
        throw new Error("无法读取响应")
      }

      let assistantContent = ""
      let sawReasoning = false

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        const chunk = decoder.decode(value)

        // 解析 SSE 数据，提取 content 字段
        const lines = chunk.split("\n")
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.slice(6))
              if (data.choices?.[0]?.delta?.content) {
                assistantContent += data.choices[0].delta.content
              }
              if (data.choices?.[0]?.delta?.reasoning_content) {
                sawReasoning = true
              }
            } catch {
              // 忽略解析错误
            }
          }
        }

        setMessages((prev) => {
          const newMessages = [...prev]
          const lastMsg = newMessages[newMessages.length - 1]
          if (lastMsg && lastMsg.role.toUpperCase() === "ASSISTANT") {
            lastMsg.content = assistantContent || (sawReasoning ? getStreamingPlaceholder(selectedFunction || undefined) : "")
          }
          return newMessages
        })
      }

      setIsStreaming(false)
      setIsLoading(false)
    } catch (error) {
      console.error("发送消息失败:", error)
      setIsLoading(false)
      setIsStreaming(false)

      // 显示错误消息
      setMessages((prev) => {
        const newMessages = [...prev]
        const lastMsg = newMessages[newMessages.length - 1]
        if (lastMsg && lastMsg.role.toUpperCase() === "ASSISTANT") {
          lastMsg.content = "抱歉，发生了错误，请稍后重试。"
        }
        return newMessages
      })
    } finally {
      if (usedWebSearch) {
        fetchWebSearchQuota()
      }
    }
  }

  const handlePrimarySubmit = () => {
    if (imageGenerationEnabled) {
      generateImage()
      return
    }

    if (selectedFunction) {
      handleFunctionSend()
      return
    }

    sendMessage()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      handlePrimarySubmit()
    }
  }

  const normalizedChatSearch = chatSearchQuery.trim().toLowerCase()
  const filteredChats = normalizedChatSearch
    ? chats.filter((chat) => chat.title.toLowerCase().includes(normalizedChatSearch))
    : chats
  const carouselAspectRatio = `${carouselConfig.designWidth} / ${carouselConfig.designHeight}`
  const visibleCarouselSlide = carouselSlides[activeCarouselIndex] ?? null
  const canSubmit = imageGenerationEnabled
    ? Boolean(input.trim())
    : webSearchEnabled
      ? Boolean(input.trim())
      : Boolean(input.trim() || uploadedAttachments.length > 0)
  const inputPlaceholder = imageGenerationEnabled
    ? "输入一句话，我会直接生成图片..."
    : webSearchEnabled
      ? "输入问题，发送时会先联网搜索再回答..."
    : selectedFunction
      ? "已选择功能，上传素材后点击发送"
      : "输入消息，或上传图像、视频、文档..."

  if (status === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-lg">加载中...</div>
      </div>
    )
  }

  if (status === "unauthenticated") {
    return null
  }

  return (
    <div className="flex h-screen overflow-hidden bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50">
      {/* 移动端遮罩 */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {carouselPreviewOpen && visibleCarouselSlide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/88 px-4 py-6 md:hidden"
          onClick={() => setCarouselPreviewOpen(false)}
        >
          <button
            type="button"
            onClick={() => setCarouselPreviewOpen(false)}
            className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white backdrop-blur-sm"
            aria-label="关闭轮播图预览"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={visibleCarouselSlide.imageData}
            alt={visibleCarouselSlide.imageName}
            className="max-h-full w-full rounded-2xl object-contain shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}

      {/* 侧边栏 */}
      <div className={`fixed md:relative inset-y-0 left-0 z-50 w-72 bg-white/80 backdrop-blur-sm border-r border-white/20 shadow-xl flex flex-col transform transition-transform duration-300 ${sidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}>
        <div className="p-4 border-b border-gray-100 bg-gradient-to-r from-blue-600 to-indigo-600">
          <div className="flex items-center justify-between">
            <Button onClick={createNewChat} className="flex-1 bg-white/20 hover:bg-white/30 text-white border-0 backdrop-blur">
              <Bot className="h-4 w-4 mr-2" />
              新建对话
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSidebarOpen(false)}
              className="ml-2 md:hidden text-white hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </Button>
          </div>
        </div>

        <div className="border-b border-gray-100 bg-white/90 px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={chatSearchQuery}
              onChange={(e) => setChatSearchQuery(e.target.value)}
              placeholder="Search chats"
              className="h-10 rounded-xl border-slate-200 bg-slate-50 pl-10 text-sm shadow-sm focus-visible:ring-blue-500"
            />
          </div>
        </div>

        <ScrollArea className="flex-1">
          <div className="p-3 space-y-1">
            {filteredChats.map((chat) => (
              <div
                key={chat.id}
                onClick={() => { selectChat(chat.id); setSidebarOpen(false) }}
                className={`group grid w-full grid-cols-[2rem_minmax(0,1fr)_2.75rem] items-center gap-3 p-3 rounded-xl cursor-pointer hover:bg-gradient-to-r hover:from-blue-50 hover:to-indigo-50 mb-1 transition-all duration-200 ${
                  currentChatId === chat.id ? "bg-gradient-to-r from-blue-100 to-indigo-100 border border-blue-200" : "border border-transparent"
                }`}
              >
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-500 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                  {chat.title[0]?.toUpperCase() || "C"}
                </div>
                <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-sm font-medium text-gray-700">
                  {chat.title}
                </span>
                <button
                  onClick={(e) => deleteChat(chat.id, e)}
                  type="button"
                  className="flex h-9 w-11 items-center justify-center justify-self-end rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-600 shadow-sm transition-colors hover:bg-red-100 hover:text-red-700"
                  title="删除对话"
                >
                  <span className="text-[10px] font-semibold leading-none">Del</span>
                </button>
              </div>
            ))}
            {filteredChats.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                No matching chats
              </div>
            )}
          </div>
        </ScrollArea>

        <div className="p-4 border-t border-gray-100 bg-gray-50/50">
          <div className="flex items-center gap-3 mb-3 p-2 rounded-xl bg-white shadow-sm">
            <Avatar className="h-10 w-10 ring-2 ring-blue-500 ring-offset-2">
              <AvatarImage src={session?.user?.image || ""} />
              <AvatarFallback className="bg-gradient-to-br from-blue-500 to-indigo-500 text-white">
                {session?.user?.username?.[0]?.toUpperCase() || "U"}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <span className="text-sm font-semibold text-gray-800 block truncate">
                {session?.user?.username || session?.user?.name}
              </span>
              <span className="text-xs text-gray-500">在线</span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {session?.user?.role === "ADMIN" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.push("/admin")}
                className="text-xs hover:bg-indigo-50 hover:text-indigo-600"
              >
                <Bot className="h-3 w-3 mr-1" />
                管理
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push("/profile")}
              className="text-xs hover:bg-blue-50 hover:text-blue-600"
            >
              <Eye className="h-3 w-3 mr-1" />
              个人
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleSignOut}
              className="text-xs hover:bg-red-50 hover:text-red-600"
            >
              <X className="h-3 w-3 mr-1" />
              退出
            </Button>
          </div>
        </div>
      </div>

      {/* 聊天区域 */}
      <div className="flex-1 flex min-w-0 flex-col overflow-hidden bg-white/50 backdrop-blur-sm">
        {/* 移动端顶栏 */}
        <div className="md:hidden flex items-center p-3 border-b border-gray-100 bg-white/80 backdrop-blur-sm">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSidebarOpen(true)}
            className="mr-2"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <span className="font-semibold text-gray-800 truncate">AI 助手</span>
        </div>
        {/* 消息列表 */}
        <ScrollArea className="flex-1 overflow-x-hidden px-3 py-4 md:p-6 md:pr-3">
          <div className="w-full space-y-6" ref={scrollRef}>
            {messages.length === 0 && (
              <div className="pt-2 md:pt-4">
                {visibleCarouselSlide && (
                  <div className="mx-auto mb-5 w-full max-w-[24rem] sm:mb-7 sm:max-w-[27rem] md:mb-12 md:max-w-5xl">
                    <div className="overflow-hidden rounded-[24px] border border-white/80 bg-gradient-to-br from-white via-slate-50 to-blue-50 shadow-lg shadow-blue-500/10 md:rounded-[28px] md:shadow-xl">
                      <button
                        type="button"
                        onClick={() => setCarouselPreviewOpen(true)}
                        className="block w-full appearance-none border-0 bg-transparent p-0 text-left md:pointer-events-none"
                        aria-label="查看轮播图大图"
                      >
                        <div className="flex h-[114px] w-full items-center justify-center px-3 pt-3 sm:h-[122px] sm:px-3.5 sm:pt-3.5 md:hidden">
                          <img
                            src={visibleCarouselSlide.imageData}
                            alt={visibleCarouselSlide.imageName}
                            className="block max-h-full max-w-full rounded-[18px] object-contain object-center"
                          />
                        </div>
                        <div
                          className="hidden md:block"
                          style={{ aspectRatio: carouselAspectRatio }}
                        >
                          <img
                            src={visibleCarouselSlide.imageData}
                            alt={visibleCarouselSlide.imageName}
                            className="block h-full w-full object-contain object-center"
                          />
                        </div>
                      </button>
                      {carouselSlides.length > 1 && (
                        <div className="flex items-center justify-center gap-2 px-4 pb-3.5 pt-2 sm:pt-2.5 md:gap-2 md:px-6 md:pb-4 md:pt-2">
                          {carouselSlides.map((slide, index) => (
                            <button
                              key={slide.id}
                              type="button"
                              onClick={() => setActiveCarouselIndex(index)}
                              className={`rounded-full transition-all ${
                                index === activeCarouselIndex ? "h-2.5 w-8 bg-blue-500" : "h-2.5 w-2.5 bg-slate-300"
                              }`}
                              aria-label={`Go to carousel slide ${index + 1}`}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="mx-auto mt-6 max-w-3xl px-4 text-center md:mt-12 md:px-0">
                  <div className="mb-5 inline-flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-indigo-500 shadow-lg shadow-blue-500/20 md:h-20 md:w-20">
                    <Bot className="h-8 w-8 text-white md:h-10 md:w-10" />
                  </div>
                  <p className="mb-2 text-[1.9rem] font-semibold tracking-tight text-gray-800 sm:text-2xl">你好！我是 AI 助手</p>
                  <p className="text-sm text-gray-500 sm:text-base">有什么可以帮助你的吗？</p>
                </div>
              </div>
            )}
            {messages.map((message) => (
              <div
                key={message.id}
                className={`mx-auto flex w-full max-w-3xl gap-4 ${
                  (message.role === "USER" || message.role === "user") ? "justify-end" : "justify-start"
                }`}
              >
                {(message.role === "ASSISTANT" || message.role === "assistant") && (
                  <Avatar className="h-10 w-10 ring-2 ring-indigo-500 ring-offset-2">
                    <AvatarFallback className="bg-gradient-to-br from-blue-500 to-indigo-500 text-white font-bold">AI</AvatarFallback>
                  </Avatar>
                )}
                <div
                  className={`max-w-[70%] rounded-2xl px-5 py-3 whitespace-pre-wrap shadow-sm ${
                    (message.role === "USER" || message.role === "user")
                      ? "bg-gradient-to-r from-blue-500 to-indigo-500 text-white"
                      : "bg-white border border-gray-100"
                  }`}
                >
                  {message.attachments?.map((attachment) => (
                    <div key={attachment.id} className="mb-3">
                      {attachment.kind === "image" && attachment.previewUrl && (
                        <img
                          src={attachment.previewUrl}
                          alt={attachment.name}
                          className={`max-h-72 w-full rounded-xl object-cover ${
                            (message.role === "USER" || message.role === "user")
                              ? "border border-white/20"
                              : "border border-gray-200"
                          }`}
                        />
                      )}
                      {attachment.kind === "video" && (
                        attachment.previewUrl ? (
                          <video
                            src={attachment.previewUrl}
                            controls
                            className={`max-h-72 w-full rounded-xl ${
                              (message.role === "USER" || message.role === "user")
                                ? "border border-white/20"
                                : "border border-gray-200"
                            }`}
                          />
                        ) : (
                          <div
                            className={`rounded-xl px-3 py-2 text-sm ${
                              (message.role === "USER" || message.role === "user")
                                ? "bg-white/15 text-white"
                                : "bg-slate-50 text-slate-700"
                            }`}
                          >
                            <div className="font-medium">{attachment.name}</div>
                            <div className="text-xs opacity-80">{attachment.mimeType || "video"}</div>
                          </div>
                        )
                      )}
                      {attachment.kind === "document" && (
                        <div
                          className={`rounded-xl px-3 py-2 text-sm ${
                            (message.role === "USER" || message.role === "user")
                              ? "bg-white/15 text-white"
                              : "bg-slate-50 text-slate-700"
                          }`}
                        >
                          <div className="font-medium">{attachment.name}</div>
                          <div className="text-xs opacity-80">{attachment.mimeType || "document"}</div>
                        </div>
                      )}
                    </div>
                  ))}
                  {message.content && <div>{message.content}</div>}
                  {(message.role === "ASSISTANT" || message.role === "assistant") && isStreaming && (
                    <span className="inline-block ml-1 animate-pulse">▊</span>
                  )}
                </div>
                {(message.role === "USER" || message.role === "user") && (
                  <Avatar className="h-10 w-10 ring-2 ring-blue-500 ring-offset-2">
                    <AvatarFallback className="bg-gradient-to-br from-blue-400 to-blue-600 text-white">
                      {session?.user?.username?.[0]?.toUpperCase() || "U"}
                    </AvatarFallback>
                  </Avatar>
                )}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>
        </ScrollArea>

        {/* 输入框 */}
        <div className="border-t border-gray-200 bg-white px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3 md:p-4">
          {/* 上传的图片预览 */}
          {uploadedAttachments.length > 0 && (
            <div className="max-w-3xl mx-auto mb-3 flex flex-wrap gap-3">
              {uploadedAttachments.map((attachment) => (
                <div key={attachment.id} className="relative group">
                  {attachment.kind === "image" && attachment.previewUrl && (
                    <img
                      src={attachment.previewUrl}
                      alt={attachment.name}
                      className="max-h-28 rounded-xl border-2 border-blue-200 shadow-md"
                    />
                  )}
                  {attachment.kind === "video" && attachment.previewUrl && (
                    <video
                      src={attachment.previewUrl}
                      controls
                      className="max-h-28 rounded-xl border-2 border-blue-200 shadow-md"
                    />
                  )}
                  {attachment.kind === "document" && (
                    <div className="min-w-56 rounded-xl border-2 border-blue-200 bg-blue-50 px-4 py-3 shadow-md">
                      <div className="font-medium text-slate-800">{attachment.name}</div>
                      <div className="text-xs text-slate-500">{attachment.mimeType || "document"}</div>
                    </div>
                  )}
                  <button
                    onClick={() => removeAttachment(attachment.id)}
                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1.5 shadow-lg hover:bg-red-600 transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="max-w-3xl mx-auto">
            {/* 上传功能菜单 */}
            {showUploadMenu && (
              <div className="mb-3 p-4 bg-white/80 backdrop-blur-sm border border-white/20 rounded-2xl shadow-xl">
                <div className="grid grid-cols-3 gap-3">
                  {uploadFunctions.map((func) => (
                    <button
                      key={func.id}
                      onClick={() => handleFunctionClick(func.id)}
                      className="flex flex-col items-center p-4 rounded-xl hover:bg-gradient-to-br hover:from-blue-50 hover:to-indigo-50 transition-all duration-200 border border-transparent hover:border-blue-200"
                    >
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-500 flex items-center justify-center mb-2 shadow-md">
                        <func.icon className="h-5 w-5 text-white" />
                      </div>
                      <span className="text-sm font-semibold text-gray-800">{func.label}</span>
                      <span className="text-[11px] text-gray-500 text-center mt-1">{func.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 图文创作选择菜单 */}
            {showCreateMenu && (
              <div className="mb-2 p-4 bg-white border rounded-lg shadow-lg">
                <div className="text-center mb-3 text-sm font-medium text-gray-700">请选择图文创作方式</div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => handleCreateSelect('image')}
                    className="flex flex-col items-center p-4 rounded-lg border-2 border-blue-200 hover:border-blue-500 hover:bg-blue-50 transition-colors"
                  >
                    <Image className="h-8 w-8 text-blue-500 mb-2" />
                    <span className="text-sm font-medium">上传图片</span>
                    <span className="text-xs text-gray-500 mt-1">根据图片生成文章</span>
                  </button>
                  <button
                    onClick={() => handleCreateSelect('theme')}
                    className="flex flex-col items-center p-4 rounded-lg border-2 border-green-200 hover:border-green-500 hover:bg-green-50 transition-colors"
                  >
                    <Code className="h-8 w-8 text-green-500 mb-2" />
                    <span className="text-sm font-medium">输入主题</span>
                    <span className="text-xs text-gray-500 mt-1">根据主题生成文章</span>
                  </button>
                </div>
              </div>
            )}
            <div className="grid grid-cols-[minmax(72px,auto)_44px_minmax(0,1fr)_68px] items-center gap-2 md:grid-cols-[minmax(96px,auto)_48px_minmax(0,1fr)_88px] md:gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={toggleImageGenerationMode}
                disabled={isLoading}
                className={`h-11 min-w-0 rounded-xl border-2 px-2 text-[10px] font-semibold leading-tight transition-all md:h-12 md:min-w-[96px] md:px-4 md:text-xs ${
                  imageGenerationEnabled
                    ? "border-red-300 bg-red-500 text-white hover:bg-red-600 hover:border-red-400"
                    : "border-gray-200 bg-gray-100 text-gray-600 hover:border-gray-300 hover:bg-gray-200"
                }`}
                title={imageGenerationEnabled ? "已启用生图模式" : "点击启用生图模式"}
              >
                生图 余{imageGenerationQuota.remaining}
              </Button>
              {/* 上传按钮 */}
              <div className="relative">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.ppt,.pptx"
                  onChange={handleFileUpload}
                  className="hidden"
                  id="file-upload"
                />
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => {
                    disableImageGenerationMode()
                    setShowUploadMenu(!showUploadMenu)
                  }}
                  className="h-11 w-11 rounded-xl border-2 transition-all hover:border-blue-400 hover:bg-blue-50 md:h-12 md:w-12"
                  title="上传文件"
                >
                  <Upload className="h-4 w-4 md:h-5 md:w-5 text-gray-600" />
                </Button>
              </div>
              <div className="relative min-w-0">
                <Input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={inputPlaceholder}
                  disabled={isLoading}
                  className="h-11 w-full rounded-xl border-2 border-gray-200 px-3 pr-[4.75rem] text-sm transition-all focus:border-blue-400 focus:ring-4 focus:ring-blue-100 md:h-12 md:pr-36 md:text-base"
                />
                <button
                  type="button"
                  onClick={toggleWebSearchMode}
                  disabled={isLoading}
                  className={`absolute right-1.5 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold transition-all [&>span:last-child]:hidden sm:[&>span:last-child]:inline md:right-3 md:px-2.5 md:py-1.5 md:text-xs ${
                    webSearchEnabled
                      ? "bg-emerald-500 text-white shadow-md shadow-emerald-500/20"
                      : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                  }`}
                  title={webSearchEnabled ? "已启用联网搜索（夸克）" : "点击启用联网搜索（夸克）"}
                >
                  <Search className="h-3.5 w-3.5" />
                  <span className="sm:hidden">{webSearchQuota.remaining}</span>
                  <span>联网 {webSearchQuota.remaining}</span>
                </button>
              </div>
              <Button
                onClick={handlePrimarySubmit}
                disabled={isLoading || !canSubmit}
                className="h-11 min-w-[68px] rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 px-3 text-sm shadow-lg shadow-blue-500/25 transition-all hover:from-blue-600 hover:to-indigo-600 md:h-12 md:min-w-[88px] md:px-6 md:text-base"
              >
                {isLoading ? (
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    {imageGenerationEnabled ? "生图中" : "发送中"}
                  </span>
                ) : (
                  imageGenerationEnabled ? "生图" : "发送"
                )}
              </Button>
            </div>
            <div className="mt-3 text-center text-xs text-gray-400">
              AI回答可能存在错误，请注意甄别
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
