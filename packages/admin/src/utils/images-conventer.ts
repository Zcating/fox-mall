import { backendUrl } from "../lib/client"

export default function imagesConverter(images: string) {
  const isLocalhost =
    images.startsWith("http://localhost:8010") ||
    images.startsWith("https://localhost:8010")

  if (isLocalhost) {
    return images
      .replace("http://localhost:8010", backendUrl)
      .replace("https://localhost:8010", backendUrl)
  }

  return images
}
