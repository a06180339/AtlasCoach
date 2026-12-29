import { Component, lazy, Suspense } from 'react'
import {
  Calculator,
  CodeXml,
  Compass,
  ExternalLink,
  FileText,
  Image,
  Network,
  Package,
  RotateCcw,
} from 'lucide-react'

const builtins = Object.freeze({
  markdown: {
    icon: FileText,
    color: 'blue',
    component: lazy(() =>
      import('./TextTools').then(({ MarkdownTool: component }) => ({
        default: component,
      })),
    ),
  },
  geometry: { icon: Compass, color: 'violet', component: GeometryTool },
  visualmania: {
    icon: CodeXml,
    color: 'blue',
    component: lazy(() => import('./VisualMania')),
  },
  graph: {
    icon: Network,
    color: 'green',
    component: lazy(() => import('./GraphTool')),
  },
  image: {
    icon: Image,
    color: 'orange',
    component: lazy(() => import('./ImageTool')),
  },
  calculator: {
    icon: Calculator,
    color: 'rose',
    component: lazy(() =>
      import('./TextTools').then(({ CalculatorTool: component }) => ({
        default: component,
      })),
    ),
  },
})

export function pluginUI(plugin) {
  return plugin.official === true && Object.hasOwn(builtins, plugin.id)
    ? builtins[plugin.id]
    : { icon: Package, color: 'blue', component: CommunityTool }
}

export function translated(t, value, fallback = '') {
  if (typeof value === 'string') return value
  return t(
    value?.zh || value?.en || fallback,
    value?.en || value?.zh || fallback,
  )
}

const categoryLabels = {
  writing: ['文档与图片', 'Documents & images'],
  markdown: ['文档', 'Documents'],
  documents: ['文档', 'Documents'],
  math: ['数学与算法', 'Math & algorithms'],
  geometry: ['几何', 'Geometry'],
  algorithms: ['算法', 'Algorithms'],
  graph: ['图论', 'Graph theory'],
  image: ['图片', 'Images'],
  images: ['图片', 'Images'],
  community: ['社区', 'Community'],
  other: ['其他', 'Other'],
  general: ['通用', 'General'],
  coach: ['教练', 'Coaching'],
}
export function categoryName(t, category) {
  return Object.hasOwn(categoryLabels, category)
    ? t(...categoryLabels[category])
    : category || t('其他', 'Other')
}

function GeometryTool({ t }) {
  return (
    <section className="toolPanel toolGeometry">
      <span className="toolGlyph tool-violet">
        <Compass />
      </span>
      <p>
        {t(
          '使用 GeoGebra 官网绘制函数和构造几何图形。此工具需要联网。',
          'Use the official GeoGebra tools to plot functions and construct geometry. An internet connection is required.',
        )}
      </p>
      <div className="toolBar">
        <a
          className="primary"
          href="https://www.geogebra.org/graphing"
          target="_blank"
          rel="noreferrer"
        >
          {t('在线图形计算器', 'Online graphing calculator')}
          <ExternalLink />
        </a>
        <a
          className="toolButton"
          href="https://www.geogebra.org/geometry"
          target="_blank"
          rel="noreferrer"
        >
          {t('在线几何工具', 'Online geometry tool')}
          <ExternalLink />
        </a>
      </div>
    </section>
  )
}

function CommunityTool({ plugin, t }) {
  return (
    <section className="toolPanel toolCommunity">
      {typeof plugin.content === 'string' && plugin.content ? (
        <pre>{plugin.content}</pre>
      ) : (
        <p>
          {t(
            '该插件没有提供文本内容。',
            'This plugin did not provide text content.',
          )}
        </p>
      )}
    </section>
  )
}

class ToolBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    const { t } = this.props
    return (
      <section className="toolPanel">
        <p className="error" role="alert">
          {t('此插件遇到错误。', 'This plugin encountered an error.')}
        </p>
        <button
          type="button"
          className="primary"
          onClick={() => this.setState({ failed: false })}
        >
          <RotateCcw />
          {t('重新加载插件', 'Reload plugin')}
        </button>
      </section>
    )
  }
}

export function PluginPanel({ plugin, t }) {
  const { component: Panel } = pluginUI(plugin)
  return (
    <ToolBoundary key={plugin.id + '@' + plugin.version} t={t}>
      <Suspense
        fallback={<p role="status">{t('正在加载插件…', 'Loading plugin…')}</p>}
      >
        <Panel plugin={plugin} t={t} />
      </Suspense>
    </ToolBoundary>
  )
}
