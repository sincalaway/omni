import { createRoot, type Root } from 'react-dom/client'

type RendererRootHotData = {
  omniRendererRoot?: Root
}

export function getOrCreateRendererRoot(
  container: HTMLElement,
  hotData?: RendererRootHotData
): Root {
  const existingRoot = hotData?.omniRendererRoot
  if (existingRoot) {
    return existingRoot
  }
  const root = createRoot(container)
  if (hotData) {
    hotData.omniRendererRoot = root
  }
  return root
}
