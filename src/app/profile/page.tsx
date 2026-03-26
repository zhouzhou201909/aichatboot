"use client"

import { useState, useEffect } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { ArrowLeft, User, Mail, Save, Settings } from "lucide-react"

export default function ProfilePage() {
  const { data: session, status, update } = useSession()
  const router = useRouter()

  const [formData, setFormData] = useState({
    username: "",
    name: "",
    email: "",
    avatar: "",
  })

  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")

  // 邮箱修改流程状态
  const [emailStep, setEmailStep] = useState<"none" | "verifyOld" | "inputNew" | "verifyNew">("none")
  const [oldEmailCode, setOldEmailCode] = useState("")
  const [newEmail, setNewEmail] = useState("")
  const [newEmailCode, setNewEmailCode] = useState("")
  const [isSendingCode, setIsSendingCode] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [emailCodeError, setEmailCodeError] = useState("")

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login")
    } else if (status === "authenticated") {
      fetchProfile()
    }
  }, [status, router])

  const fetchProfile = async () => {
    try {
      const res = await fetch("/api/profile")
      if (res.ok) {
        const data = await res.json()
        setFormData({
          username: data.username || "",
          name: data.name || "",
          email: data.email || "",
          avatar: data.avatar || "",
        })
      }
    } catch (err) {
      console.error("获取用户信息失败:", err)
    }
  }

  // 发送验证码（通用）
  const sendVerificationCode = async (email: string) => {
    setIsSendingCode(true)
    setEmailCodeError("")

    try {
      const response = await fetch("/api/send-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      })

      const data = await response.json()

      if (response.ok) {
        setCountdown(60)
        const timer = setInterval(() => {
          setCountdown((prev) => {
            if (prev <= 1) {
              clearInterval(timer)
              return 0
            }
            return prev - 1
          })
        }, 1000)
      } else {
        setEmailCodeError(data.error || "发送失败")
      }
    } catch {
      setEmailCodeError("网络错误")
    } finally {
      setIsSendingCode(false)
    }
  }

  // 步骤1：验证旧邮箱 - 直接发送验证码到旧邮箱
  const handleVerifyOldEmail = async () => {
    await sendVerificationCode(formData.email)
  }

  // 步骤2：验证旧邮箱验证码
  const handleConfirmOldCode = async () => {
    if (!oldEmailCode) {
      setEmailCodeError("请输入验证码")
      return
    }

    setIsLoading(true)
    setEmailCodeError("")

    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verifyOldEmail",
          oldEmail: formData.email,
          verificationCode: oldEmailCode,
        }),
      })

      const data = await res.json()

      if (res.ok) {
        setEmailStep("inputNew")
        setOldEmailCode("")
        setEmailCodeError("")
      } else {
        setEmailCodeError(data.error || "验证失败")
      }
    } catch {
      setEmailCodeError("网络错误")
    } finally {
      setIsLoading(false)
    }
  }

  // 步骤3：发送验证码到新邮箱
  const handleSendToNewEmail = async () => {
    if (!newEmail || !newEmail.includes("@")) {
      setEmailCodeError("请输入有效的新邮箱")
      return
    }

    if (newEmail === formData.email) {
      setEmailCodeError("新邮箱不能与旧邮箱相同")
      return
    }

    await sendVerificationCode(newEmail)
    setEmailStep("verifyNew")
  }

  // 步骤4：确认新邮箱验证码
  const handleConfirmNewEmail = async () => {
    setIsLoading(true)
    setEmailCodeError("")

    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "changeEmail",
          newEmail,
          verificationCode: newEmailCode,
        }),
      })

      const data = await res.json()

      if (res.ok) {
        setSuccess("邮箱修改成功")
        setFormData((prev) => ({ ...prev, email: newEmail }))
        setEmailStep("none")
        setNewEmail("")
        setNewEmailCode("")
        await update({ email: newEmail })
      } else {
        setEmailCodeError(data.error || "修改失败")
      }
    } catch {
      setEmailCodeError("网络错误")
    } finally {
      setIsLoading(false)
    }
  }

  // 保存用户名修改
  const handleSaveUsername = async () => {
    setIsLoading(true)
    setError("")
    setSuccess("")

    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updateUsername",
          username: formData.username,
          name: formData.name,
        }),
      })

      const data = await res.json()

      if (res.ok) {
        setSuccess("保存成功")
        await update({ name: formData.name, username: formData.username })
      } else {
        setError(data.error || "保存失败")
      }
    } catch {
      setError("网络错误")
    } finally {
      setIsLoading(false)
    }
  }

  if (status === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50">
        <div className="flex items-center gap-3 text-gray-600">
          <span className="h-6 w-6 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
          <span>加载中...</span>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 py-8 p-4">
      <div className="max-w-2xl mx-auto">
        {/* 头部 */}
        <div className="flex items-center gap-4 mb-8">
          <Link href="/">
            <Button variant="outline" size="icon" className="rounded-xl">
              <ArrowLeft className="h-5 w-5" />
            </Button>
          </Link>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-500 flex items-center justify-center shadow-lg shadow-blue-500/30">
              <User className="h-5 w-5 text-white" />
            </div>
            <h1 className="text-2xl font-bold text-gray-800">个人中心</h1>
          </div>
        </div>

        <div className="space-y-6">
          {/* 基本信息卡片 */}
          <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-6">
            <div className="flex items-center gap-3 mb-6">
              <User className="h-5 w-5 text-blue-500" />
              <h2 className="text-lg font-semibold text-gray-800">基本信息</h2>
            </div>

            <div className="flex items-center gap-4 mb-6 p-4 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-2xl">
              <Avatar className="h-16 w-16 ring-4 ring-white shadow-md">
                <AvatarImage src={formData.avatar} />
                <AvatarFallback className="bg-gradient-to-br from-blue-500 to-indigo-500 text-white text-xl">
                  {formData.username?.[0]?.toUpperCase() || "U"}
                </AvatarFallback>
              </Avatar>
              <div>
                <p className="font-semibold text-gray-800">{formData.username}</p>
                <p className="text-sm text-gray-500">
                  角色: <span className="text-blue-600 font-medium">{session?.user?.role === "ADMIN" ? "管理员" : "用户"}</span>
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="username" className="text-gray-700 font-medium">用户名</Label>
                <Input
                  id="username"
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  className="h-11 rounded-xl border-2 border-gray-200 focus:border-blue-400 focus:ring-4 focus:ring-blue-100 transition-all px-4"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="name" className="text-gray-700 font-medium">姓名/昵称</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="h-11 rounded-xl border-2 border-gray-200 focus:border-blue-400 focus:ring-4 focus:ring-blue-100 transition-all px-4"
                />
              </div>

              <Button
                onClick={handleSaveUsername}
                disabled={isLoading}
                className="w-full h-12 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 hover:from-blue-600 hover:to-indigo-600 shadow-lg shadow-blue-500/25 transition-all font-medium"
              >
                {isLoading ? (
                  <span className="flex items-center gap-2">
                    <span className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    保存中...
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <Save className="h-4 w-4" />
                    保存修改
                  </span>
                )}
              </Button>

              {error && <p className="text-red-500 text-sm text-center p-3 bg-red-50 rounded-xl">{error}</p>}
              {success && <p className="text-green-600 text-sm text-center p-3 bg-green-50 rounded-xl">{success}</p>}
            </div>
          </div>

          {/* 邮箱修改卡片 */}
          <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-6">
            <div className="flex items-center gap-3 mb-6">
              <Mail className="h-5 w-5 text-indigo-500" />
              <h2 className="text-lg font-semibold text-gray-800">修改邮箱</h2>
            </div>

            {emailStep === "none" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between p-4 bg-gradient-to-r from-gray-50 to-blue-50 rounded-2xl border border-gray-100">
                  <div>
                    <p className="text-sm text-gray-500">当前邮箱</p>
                    <p className="font-medium text-gray-800">{formData.email}</p>
                  </div>
                  <Button
                    onClick={() => setEmailStep("verifyOld")}
                    variant="outline"
                    className="rounded-xl border-2 border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50"
                  >
                    修改邮箱
                  </Button>
                </div>
              </div>
            )}

            {emailStep === "verifyOld" && (
              <div className="space-y-4">
                <div className="p-4 bg-blue-50 rounded-2xl border border-blue-100">
                  <p className="text-sm text-blue-700">
                    为了安全起见，请先验证您的旧邮箱：<strong>{formData.email}</strong>
                  </p>
                  <p className="text-xs text-blue-600 mt-1">验证码将发送到您的旧邮箱</p>
                </div>

                <div className="space-y-2">
                  <Label className="text-gray-700 font-medium">验证码</Label>
                  <div className="flex gap-2">
                    <Input
                      value={oldEmailCode}
                      onChange={(e) => setOldEmailCode(e.target.value)}
                      placeholder="输入验证码"
                      className="h-11 rounded-xl border-2 border-gray-200 focus:border-blue-400 focus:ring-4 focus:ring-blue-100 transition-all px-4 flex-1"
                    />
                    <Button
                      onClick={handleVerifyOldEmail}
                      disabled={isSendingCode || countdown > 0}
                      variant="outline"
                      className="h-11 rounded-xl border-2 border-blue-200 hover:border-blue-400 hover:bg-blue-50"
                    >
                      {isSendingCode ? "发送中" : countdown > 0 ? `${countdown}s` : "获取验证码"}
                    </Button>
                  </div>
                </div>

                {emailCodeError && <p className="text-red-500 text-sm p-3 bg-red-50 rounded-xl">{emailCodeError}</p>}

                <div className="flex gap-2">
                  <Button onClick={handleConfirmOldCode} disabled={isLoading || !oldEmailCode} className="rounded-xl">
                    确认验证
                  </Button>
                  <Button onClick={() => { setEmailStep("none"); setOldEmailCode(""); setEmailCodeError("") }} variant="outline" className="rounded-xl">
                    取消
                  </Button>
                </div>
              </div>
            )}

            {emailStep === "inputNew" && (
              <div className="space-y-4">
                <div className="p-4 bg-green-50 rounded-2xl border border-green-100">
                  <p className="text-sm text-green-700">旧邮箱验证成功！请输入您的新邮箱地址</p>
                </div>

                <div className="space-y-2">
                  <Label className="text-gray-700 font-medium">新邮箱</Label>
                  <Input
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="输入您的新邮箱"
                    type="email"
                    className="h-11 rounded-xl border-2 border-gray-200 focus:border-blue-400 focus:ring-4 focus:ring-blue-100 transition-all px-4"
                  />
                </div>

                {emailCodeError && <p className="text-red-500 text-sm p-3 bg-red-50 rounded-xl">{emailCodeError}</p>}

                <div className="flex gap-2">
                  <Button onClick={handleSendToNewEmail} disabled={isSendingCode} className="rounded-xl">
                    {isSendingCode ? "发送中..." : "发送验证码到新邮箱"}
                  </Button>
                  <Button onClick={() => { setEmailStep("verifyOld"); setEmailCodeError("") }} variant="outline" className="rounded-xl">
                    返回
                  </Button>
                </div>
              </div>
            )}

            {emailStep === "verifyNew" && (
              <div className="space-y-4">
                <div className="p-4 bg-green-50 rounded-2xl border border-green-100">
                  <p className="text-sm text-green-700">
                    验证码已发送到新邮箱：<strong>{newEmail}</strong>
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="text-gray-700 font-medium">验证码</Label>
                  <div className="flex gap-2">
                    <Input
                      value={newEmailCode}
                      onChange={(e) => setNewEmailCode(e.target.value)}
                      placeholder="输入新邮箱验证码"
                      className="h-11 rounded-xl border-2 border-gray-200 focus:border-blue-400 focus:ring-4 focus:ring-blue-100 transition-all px-4 flex-1"
                    />
                    <Button
                      onClick={() => sendVerificationCode(newEmail)}
                      disabled={isSendingCode || countdown > 0}
                      variant="outline"
                      className="h-11 rounded-xl border-2 border-green-200 hover:border-green-400 hover:bg-green-50"
                    >
                      {isSendingCode ? "发送中" : countdown > 0 ? `${countdown}s` : "重新发送"}
                    </Button>
                  </div>
                </div>

                {emailCodeError && <p className="text-red-500 text-sm p-3 bg-red-50 rounded-xl">{emailCodeError}</p>}

                <div className="flex gap-2">
                  <Button onClick={handleConfirmNewEmail} disabled={isLoading || !newEmailCode} className="rounded-xl">
                    {isLoading ? "修改中..." : "确认修改"}
                  </Button>
                  <Button onClick={() => { setEmailStep("inputNew"); setNewEmailCode(""); setEmailCodeError("") }} variant="outline" className="rounded-xl">
                    返回
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* 其他设置 */}
          <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-6">
            <div className="flex items-center gap-3 mb-4">
              <Settings className="h-5 w-5 text-gray-500" />
              <h2 className="text-lg font-semibold text-gray-800">其他设置</h2>
            </div>
            <div className="text-center text-gray-500 py-4">
              暂无其他可设置项
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}