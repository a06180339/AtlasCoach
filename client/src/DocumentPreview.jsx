import React, { useEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'

export default function DocumentPreview({ text, close, t }) {
  const ref = useRef()
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="studioPermission documentPreview"
      onCancel={close}
    >
      <div className="heading">
        <b>{t('文档预览', 'Document preview')}</b>
        <button onClick={close}>{t('继续编辑', 'Back to editor')}</button>
      </div>
      <Markdown
        skipHtml
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[
          [rehypeKatex, { trust: false, maxExpand: 500, maxSize: 20 }],
        ]}
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ children }) => <span>{children}</span>,
        }}
      >
        {text}
      </Markdown>
    </dialog>
  )
}
