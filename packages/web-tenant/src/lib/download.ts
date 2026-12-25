import { expectData, type ExportCsvResponse } from "@fox-mall/web-core"
import { api } from "@/app-services"

export const downloadTextFile = (filename: string, content: string, mimeType: string): void => {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.style.display = "none"
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export const downloadCsvText = (filename: string, content: string): void => {
  downloadTextFile(filename, content, "text/csv;charset=utf-8")
}

export const exportMerchantCsv = async (kind: string): Promise<ExportCsvResponse> => {
  const result = await api.GET("/merchant/ops/export", { params: { query: { kind } } })
  const data = expectData(result)
  downloadCsvText(data.filename, data.content)
  return data
}

export const buildProductsCsvTemplate = (): string =>
  [
    "商品名称,类目,售价,库存,商品卖点",
    "示例商品,生鲜食材,19.90,50,当日现采新鲜直达",
    ""
  ].join("\r\n")
