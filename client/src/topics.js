import names from './topics.en.json'

export function englishTopic(name) {
  return Object.hasOwn(names, name) ? names[name] : name
}
export function topic(name, t) {
  return t(name, englishTopic(name))
}
export function matchesTopic(node, query) {
  const clean = (s) => String(s).toLowerCase().replace(/[’']/g, '').trim()
  return [node.name, englishTopic(node.name), ...(node.aliases || [])].some(
    (label) => clean(label).includes(clean(query)),
  )
}
export function bankTag(value, original) {
  if (value === englishTopic(original)) return original
  return (
    Object.keys(names).find(
      (key) => names[key].toLowerCase() === value.trim().toLowerCase(),
    ) ?? value
  )
}
