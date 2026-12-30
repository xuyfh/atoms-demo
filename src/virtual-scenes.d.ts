declare module 'virtual:forma-scenes' {
  export interface Scene {
    key: string
    digest: string
    size: number
    width: number
    height: number
    bytes: number
    sha256: string
    url: string
    assets: { length: number; digest: string }[]
    layers: () => Promise<{ template: string; sprites: string[]; poster: string }>
  }
  const scenes: Scene[]
  export default scenes
}
