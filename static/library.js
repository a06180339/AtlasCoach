for (const pick of document.querySelectorAll('[data-pick]')) {
  pick.onclick = () =>
    location.assign(pick.parentElement.querySelector('select').value)
}
for (const button of document.querySelectorAll('[data-preview]')) {
  button.onclick = async () => {
    let text
    if (button.dataset.preview === 'statement') {
      const form = document.querySelector('#statement-editor')
      if (!form.reportValidity()) return
      try {
        const r = await fetch('/learn/authoring/preview', {
          method: 'POST',
          body: new URLSearchParams(new FormData(form)),
        })
        text = await r.text()
        if (!r.ok) {
          alert(document.documentElement.lang === 'en' ? 'Check the title, statement length and samples before previewing.' : r.status === 400 ? text : '无法读取预览，请重新打开题目。')
          return
        }
      } catch {
        alert(document.documentElement.lang === 'en' ? 'Preview failed. Check the local service.' : '预览失败，请检查本地服务。')
        return
      }
    } else text = button.form.elements[button.dataset.preview].value
    parent.postMessage({ atlasPreview: text }, 'http://tauri.localhost')
  }
}
const editor = document.querySelector('#note-editor')
if (editor) {
  let dirty = false
  editor.oninput = () => (dirty = true)
  editor.onsubmit = (e) => {
    if (dirty && e.submitter?.value === 'toggle') {
      e.preventDefault()
      alert(document.documentElement.lang === 'en' ? 'Save your changes first.' : '请先保存当前修改。')
      return
    }
    dirty = false
  }
  window.addEventListener('beforeunload', (event) => {
    if (dirty) {
      event.preventDefault()
      event.returnValue = ''
    }
  })
}
