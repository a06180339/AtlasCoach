// Localize only the editor chrome. Never translate a saved title, draft or file path.
;(() => {
  const labels = {
    出题台: 'Problem Studio',
    '编写竞赛题面、样例和题解，随时回来继续。':
      'Write a problem statement, add samples, and draft an editorial.',
    '＋ 新建题目': '+ New problem',
    我的出题: 'My problems',
    搜索题目: 'Search problems',
    输入题目名称: 'Search by title',
    '题面 · 题解': 'Statement · Editorial',
    题面: 'Statement',
    题解: 'Editorial',
    '还没有题目。填写右侧题面，保存后就会出现在这里。':
      'Save your first statement to see it here.',
    编辑题目: 'Editing problem',
    新题草稿: 'New draft',
    未命名题目: 'Untitled problem',
    '下载题面 .md': 'Download statement (.md)',
    编辑内容: 'Editor tabs',
    题目名称: 'Title',
    '例如：星星的旅行': 'e.g. Journey to the Stars',
    题目背景: 'Background',
    '可选，介绍故事或问题背景。': 'Optional story or context.',
    题目描述: 'Problem statement',
    '描述任务、变量及规则。支持 Markdown 和 LaTeX 语法。':
      'Explain the task, variables, and rules. Markdown and LaTeX are supported.',
    输入格式: 'Input format',
    输出格式: 'Output format',
    '第一行输入……': 'The first line contains…',
    '输出……': 'Print…',
    样例: 'Samples',
    '输入和输出按原始文本保存。':
      'Sample spacing and line breaks are preserved.',
    '＋ 添加样例': '+ Add sample',
    移除: 'Remove',
    输入: 'Input',
    输出: 'Output',
    提示与说明: 'Notes and constraints',
    '样例解释、数据范围、特殊说明。':
      'Explain the samples, constraints, or special cases.',
    预览题面: 'Preview statement',
    保存题面: 'Save statement',
    '与当前题目关联的独立 Markdown 文档。':
      'A separate Markdown file linked to this problem.',
    '下载题解 .md': 'Download editorial (.md)',
    题解正文: 'Editorial text',
    '## 思路\n\n## 正确性证明\n\n## 复杂度分析\n\n## 参考实现':
      '## Approach\n\n## Proof of correctness\n\n## Complexity\n\n## Reference implementation',
    预览题解: 'Preview editorial',
    保存题解: 'Save editorial',
    '保存题面后，可以在同一题目中编辑并保存题解。':
      'Save the statement first to add an editorial.',
    本地保存位置: 'Local folder',
    '保存为 problem.md': 'Saved as problem.md',
    '保存为 solution.md': 'Saved as solution.md',
    '题面已保存。可继续编辑题解。':
      'Statement saved. You can now add an editorial.',
    '题解已保存，与当前题目关联。':
      'Editorial saved and linked to this problem.',
    '题面已在其他窗口修改。请复制当前内容并重新打开题目。':
      'Statement changed elsewhere. Copy your edits before reopening.',
    '题解已在其他窗口修改。请复制当前内容并重新打开题目。':
      'Editorial changed elsewhere. Copy your edits before reopening.',
    '题解过长或包含无效字符。':
      'Editorial too long or contains invalid characters.',
    '题面过长或包含保留标记，请调整后保存。':
      'Statement too long or contains reserved markers.',
    '请输入 1–100 字的单行题目名称。':
      'Enter a single-line title of 1–100 characters.',
    '样例数量无效（最多 50 组）。': 'Use at most 50 samples.',
  }
  function localize(language) {
    const en = language === 'en'
    const dict = Object.create(null)
    for (const [zh, english] of Object.entries(labels)) {
      const es = window.atlasSpanish?.[english] ?? english
      dict[zh] = dict[english] = dict[es] = language === 'es' ? es : en ? english : zh
    }
    const root = document.querySelector('.authoring')
    if (!root) return
    const form = root.querySelector('#statement-editor')
    let lang = form.querySelector('input[name=lang]')
    if (!lang) {
      lang = document.createElement('input')
      lang.type = 'hidden'
      lang.name = 'lang'
      form.append(lang)
    }
    lang.value = language
    const title = form.querySelector('[name=title]')
    for (const el of [
      root,
      ...root.querySelectorAll(
        'h1,h2,h3,label,summary,button,a,p,small,.author-save span,.author-list-head span,input,textarea,nav',
      ),
      ...document.querySelectorAll('.notice'),
    ]) {
      if (el.matches('.author-document-head h2') && title.defaultValue) continue
      for (const attr of ['placeholder', 'aria-label']) {
        const v = el.getAttribute(attr)
        if (Object.hasOwn(dict, v)) el.setAttribute(attr, dict[v])
      }
      if (el.matches('textarea,input')) continue
      for (const node of el.childNodes) {
        if (node.nodeType !== 3) continue
        const v = node.data.trim()
        if (Object.hasOwn(dict, v)) node.data = node.data.replace(v, dict[v])
        else if (/^(样例|Sample|Ejemplo) #\d+$/.test(v))
          node.data = v.replace(/^(样例|Sample|Ejemplo)/, language === 'es' ? 'Ejemplo' : en ? 'Sample' : '样例')
        else if (el.matches('.author-list-head span'))
          node.data = v.replace(
            / 道$| problems?$| problemas?$/,
            language === 'es' ? (v.startsWith('1 ') ? ' problema' : ' problemas') : en ? (v.startsWith('1 ') ? ' problem' : ' problems') : ' 道',
          )
      }
    }
  }
  window.addEventListener('message', (e) => {
    if (
      e.origin !== 'http://tauri.localhost' ||
      e.source !== parent ||
      !['zh', 'en', 'es'].includes(e.data?.lang)
    )
      return
    document.documentElement.lang = e.data.lang
    if (!document.querySelector('.authoring')) return
    localize(e.data.lang)
    if (!window.atlasSampleObserver) {
      window.atlasSampleObserver = new MutationObserver(() =>
        localize(document.documentElement.lang),
      )
      window.atlasSampleObserver.observe(
        document.querySelector('#author-samples'),
        { childList: true },
      )
    }
  })
})()
