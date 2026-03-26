export type AttachmentKind = "image" | "video" | "document"

export interface Attachment {
  id: string
  name: string
  kind: AttachmentKind
  mimeType: string
  previewUrl?: string
}

export interface Message {
  id: string
  content: string
  role: "USER" | "ASSISTANT"
  createdAt: Date
  attachments?: Attachment[]
}

export interface Chat {
  id: string
  title: string
  createdAt: Date
  updatedAt: Date
}

export interface ChatWithMessages extends Chat {
  messages: Message[]
}
