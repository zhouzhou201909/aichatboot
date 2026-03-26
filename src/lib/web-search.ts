export const DAILY_WEB_SEARCH_LIMIT = 10
export const WEB_SEARCH_API_URL = "https://open.bigmodel.cn/api/paas/v4/web_search"
export const DEFAULT_WEB_SEARCH_ENGINE = "search_pro_quark"
export const DEFAULT_WEB_SEARCH_COUNT = 5
export const DEFAULT_WEB_SEARCH_CONTENT_SIZE = "high"

export const buildWebSearchPrompt = (currentDate: string) =>
  `今天是 ${currentDate}。请优先基于联网搜索结果回答用户问题，尽量使用最新且可信的信息；如果搜索结果不足以支持结论，请明确说明不确定性。`
