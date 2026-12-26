export function download(data, filename, type) {
  const blobUrl =
    typeof data !== 'string' || type
      ? URL.createObjectURL(
          data instanceof Blob ? data : new Blob([data], { type }),
        )
      : null
  const anchor = document.createElement('a')
  anchor.href = blobUrl || data
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl), 1500)
}

export function readToolStorage(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

export function saveToolStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* The current session can continue without local storage. */
  }
}
