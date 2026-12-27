(() => {
  const samples = document.querySelector('#author-samples');
  const template = document.querySelector('#sample-template');
  const add = document.querySelector('#add-sample');
  function renumber() {
    const rows = [...samples.querySelectorAll('.author-sample')];
    rows.forEach((row, i) => { row.querySelector('h3').textContent = (document.documentElement.lang === 'es' ? 'Ejemplo #' : document.documentElement.lang === 'en'  ? 'Sample #' : '样例 #') + (i + 1); });
    add.disabled = rows.length >= 50;
  }
  add.addEventListener('click', () => {
    samples.append(template.content.cloneNode(true));
    renumber();
    samples.lastElementChild.querySelector('textarea').focus();
    samples.dispatchEvent(new Event('input', { bubbles: true }));
  });
  samples.addEventListener('click', event => {
    const button = event.target.closest('[data-remove-sample]');
    if (!button) return;
    const row = button.closest('.author-sample');
    if ([...row.querySelectorAll('textarea')].some(input => input.value) && !window.confirm(document.documentElement.lang === 'es' ? '¿Eliminar este ejemplo?' : document.documentElement.lang === 'en'  ? 'Remove this sample?' : '移除这组样例？')) return;
    row.remove();
    renumber();
    samples.dispatchEvent(new Event('input', { bubbles: true }));
  });
  renumber();
  const search = document.querySelector('#author-search');
  if (search) search.addEventListener('input', () => {
    const q = search.value.toLocaleLowerCase().trim();
    document.querySelectorAll('.author-item').forEach(item => {
      item.hidden = !item.dataset.title.toLocaleLowerCase().includes(q);
    });
  });
  const dirty = new Set();
  document.querySelectorAll('.author-form').forEach(form => {
    form.addEventListener('input', () => dirty.add(form));
    form.addEventListener('submit', event => {
      if ([...dirty].some(other => other !== form) && !window.confirm(document.documentElement.lang === 'es' ? 'Hay cambios sin guardar en el otro editor. ¿Continuar?' : document.documentElement.lang === 'en'  ? 'The other editor has unsaved changes. Continue?' : '另一个编辑区尚未保存，仍要继续吗？')) {
        event.preventDefault();
        return;
      }
      dirty.clear();
    });
  });
  window.addEventListener('beforeunload', event => {
    if (dirty.size) { event.preventDefault(); event.returnValue = ''; }
  });
})();
