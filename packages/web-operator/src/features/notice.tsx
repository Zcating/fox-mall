import { Alert } from "@fox-mall/web-core"

export type Notice = {
  readonly tone: "success" | "error"
  readonly message: string
}

export const successNotice = (message: string): Notice => ({ tone: "success", message })

export const errorNotice = (message: string): Notice => ({ tone: "error", message })

export const NoticeAlert = ({ notice }: { readonly notice: Notice | undefined }) =>
  notice === undefined ? null : <Alert tone={notice.tone}>{notice.message}</Alert>
