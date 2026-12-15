import config from "virtual:fox-mall/config"

export default function imagesConverter(images: string) {
  const isLocalhost =
    images.startsWith("http://localhost:8010") ||
    images.startsWith("https://localhost:8010")

  if (isLocalhost) {
    return images
      .replace("http://localhost:8010", config.backendUrl)
      .replace("https://localhost:8010", config.backendUrl)
  }

  return images
}
