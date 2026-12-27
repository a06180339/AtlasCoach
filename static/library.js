// Native maxlength can silently discard the end of a paste. Keep the whole
// draft visible and block saving until it fits, including on an HTTP 422 retry.
const libraryError = document.getElementById('library-error')
if (libraryError) {
  for (const form of document.querySelectorAll('form')) {
    const fields = [...form.querySelectorAll('[maxlength]')]
    function validate() {
      const en = document.documentElement.lang === 'en'
      for (const field of fields) {
        const extra = field.value.length - field.maxLength
        const label = field.name === 'note' ? (en ? 'Note' : '笔记') : (en ? 'Title' : '名称')
        field.setCustomValidity(extra <= 0 ? '' : document.documentElement.lang === 'es' ? 'El límite es de ' + field.maxLength + ' caracteres. Acorta el texto antes de guardar.' : en
          ? label + ' exceeds the limit of ' + field.maxLength + '. Shorten it before saving.'
          : label + '超过 ' + field.maxLength + ' 字符，请缩短后再保存。')
      }
      const invalid = fields.find(field => field.validity.customError)
      libraryError.hidden = !invalid
      libraryError.textContent = invalid ? invalid.validationMessage : ''
    }
    for (const field of fields) {
      field.addEventListener('input', validate)
      field.addEventListener('paste', event => {
        if (!event.clipboardData) return
        const text = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
        const remaining = field.value.length - (field.selectionEnd - field.selectionStart)
        if (remaining + text.length <= field.maxLength) return
        event.preventDefault()
        field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end')
        field.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    if (fields.some(field => field.value.length > field.maxLength)) validate()
  }
}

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
          alert(document.documentElement.lang === 'es' ? 'Comprueba el título, la longitud y los ejemplos.' : document.documentElement.lang === 'en'  ? 'Check the title, statement length and samples before previewing.' : r.status === 400 ? text : '无法读取预览，请重新打开题目。')
          return
        }
      } catch {
        alert(document.documentElement.lang === 'es' ? 'No se pudo mostrar la vista previa. Comprueba el servicio local.' : document.documentElement.lang === 'en'  ? 'Preview failed. Check the local service.' : '预览失败，请检查本地服务。')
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
      alert(document.documentElement.lang === 'es' ? 'Guarda los cambios primero.' : document.documentElement.lang === 'en'  ? 'Save your changes first.' : '请先保存当前修改。')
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
