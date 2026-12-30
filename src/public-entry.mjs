export const hostedStudio = 'https://forma-studio-team-0o2rsu.chummy-cedar-3514.chatgpt.site/'

// Use a top-level navigation so the desk session stays first-party. Never relay
// arbitrary query values, private fragments or project data to another origin.
export function publicDestination(url) {
  if (
    url.origin !== 'https://xuyfh.github.io' ||
    !['/atoms-demo/', '/atoms-demo/index.html'].includes(url.pathname) ||
    url.hash ||
    ['local', 'example', 'team', 'share-receiver'].some((key) => url.searchParams.has(key))
  )
    return
  return hostedStudio + (url.searchParams.has('home') ? '?home' : '')
}
