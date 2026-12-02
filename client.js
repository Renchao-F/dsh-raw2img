// dsh-raw2img client half: the raw_to_png result card. The browser module
// loader evaluates this file; React comes from the host module table, so the
// bundle ships no framework copy. The card renders only what the Host already
// committed: an attachment reference from the result content, loaded through
// the Gateway-authorized loader the tool view receives.
window.__ModuleLoader__.load({
  id: 'dsh-raw2img',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'raw2img'

    const EN = {
      title: 'RAW preview',
      converting: 'Converting RAW…',
      unavailable: 'Preview unavailable',
      alt: 'RAW preview of',
      embedded: 'camera preview',
      external: 'external decode',
    }
    const ZH = {
      title: 'RAW 预览',
      converting: '正在转换 RAW…',
      unavailable: '预览不可用',
      alt: 'RAW 预览：',
      embedded: '内嵌预览',
      external: '外部解码',
    }

    /** The envelope `raw_to_png` renders, matched for its preview facts. */
    const ENVELOPE = /\(source: (embedded|external) (\d+)x(\d+) px\)/u

    const CONTAINER = {
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      maxWidth: '480px',
      padding: '10px 12px',
      border: '1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 128, 0.25))',
      borderRadius: 'var(--dsw-alias-radius-md, 10px)',
    }
    const HEADER = { display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0 }
    const TITLE = { fontWeight: 600 }
    const PATH = {
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      fontSize: '0.85em',
      opacity: 0.7,
    }
    const IMAGE = {
      display: 'block',
      maxWidth: '100%',
      maxHeight: '320px',
      width: 'auto',
      height: 'auto',
      borderRadius: 'var(--dsw-alias-radius-sm, 8px)',
      border: '1px solid var(--dsw-alias-border-subtle, rgba(128, 128, 128, 0.2))',
    }
    const HINT = { fontSize: '0.85em', opacity: 0.75 }
    const ERROR = { ...HINT, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '120px', overflow: 'hidden' }
    const FOOTER = { display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '0.8em', opacity: 0.65 }

    /**
     * Whether a wire value is a non-null object.
     * @param {unknown} value - unvalidated wire value.
     * @returns {boolean} true for a plain object.
     */
    function isObject(value) {
      return typeof value === 'object' && value !== null && !Array.isArray(value)
    }

    /**
     * The last path segment, for a compact label.
     * @param {string} value - full path.
     * @returns {string} the file name.
     */
    function basename(value) {
      const parts = value.split(/[\\/]/u)
      return parts[parts.length - 1] || value
    }

    /**
     * Format a byte count for the footer.
     * @param {number} bytes - payload size.
     * @returns {string} a short size label.
     */
    function formatBytes(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return ''
      if (bytes < 1024) return `${bytes} B`
      if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    }

    /**
     * Find the durable image block in a settled result.
     * @param {unknown} block - result block.
     * @returns {{ attachmentId: string, mediaType: string, bytes: number, width: number, height: number } | undefined} the reference.
     */
    function imageReference(block) {
      if (!isObject(block) || block.isError === true) return undefined
      const content = Array.isArray(block.content) ? block.content : []
      for (const part of content) {
        if (!isObject(part) || part.type !== 'image' || !isObject(part.attachment)) continue
        const { attachmentId, mediaType, bytes, width, height } = part.attachment
        if (typeof attachmentId === 'string' && attachmentId !== '' && typeof mediaType === 'string') {
          return {
            attachmentId,
            mediaType,
            bytes: typeof bytes === 'number' ? bytes : 0,
            width: typeof width === 'number' ? width : 0,
            height: typeof height === 'number' ? height : 0,
          }
        }
      }
      return undefined
    }

    /**
     * The first text block of a result, used for failure detail.
     * @param {unknown} block - result block.
     * @returns {string | undefined} the text.
     */
    function firstText(block) {
      if (!isObject(block) || !Array.isArray(block.content)) return undefined
      for (const part of block.content) {
        if (isObject(part) && part.type === 'text' && typeof part.text === 'string') return part.text
      }
      return undefined
    }

    /**
     * Read the preview source and source size from the rendered envelope.
     * @param {unknown} block - result block.
     * @returns {{ source: 'embedded' | 'external' } | undefined} the preview facts.
     */
    function previewFacts(block) {
      const text = firstText(block)
      if (text === undefined) return undefined
      const match = ENVELOPE.exec(text)
      if (match === null) return undefined
      return { source: match[1] === 'external' ? 'external' : 'embedded' }
    }

    /**
     * The result card for raw_to_png.
     * @param {object} props - Tool view owner props.
     * @param {(key: string) => string} t - namespace translator.
     * @returns {object} React element.
     */
    function renderCard(props, t) {
      const { phase, block } = props
      const settled = phase === 'result'
      const failed = settled && isObject(block) && block.isError === true
      const reference = failed ? undefined : imageReference(block)
      const attachmentId = reference === undefined ? undefined : reference.attachmentId
      const [url, setUrl] = React.useState(undefined)
      const [state, setState] = React.useState('idle')
      const loadImageRef = React.useRef(props.loadImage)
      loadImageRef.current = props.loadImage

      React.useEffect(() => {
        const loadImage = loadImageRef.current
        if (attachmentId === undefined || typeof loadImage !== 'function') {
          setUrl(undefined)
          setState('idle')
          return undefined
        }
        let alive = true
        setState('loading')
        Promise.resolve(loadImage(reference)).then((value) => {
          if (!alive) return
          setUrl(value)
          setState('ready')
        }).catch(() => {
          if (alive) setState('failed')
        })
        return () => {
          alive = false
        }
      }, [attachmentId])

      const meta = settled && isObject(block) && isObject(block.meta) ? block.meta : undefined
      const path = meta !== undefined && typeof meta.path === 'string' ? meta.path : undefined
      const facts = settled ? previewFacts(block) : undefined
      const hint = failed || state === 'failed'
        ? t('unavailable')
        : phase === 'result'
          ? t('unavailable')
          : t('converting')
      const failureText = failed ? firstText(block) : undefined

      const children = [
        h('div', { key: 'header', style: HEADER },
          h('span', { key: 'title', style: TITLE }, t('title')),
          path === undefined ? null : h('span', { key: 'path', style: PATH, title: path }, basename(path)),
        ),
      ]
      if (url !== undefined) {
        children.push(h('img', {
          key: 'image',
          src: url,
          alt: `${t('alt')} ${path === undefined ? 'RAW' : basename(path)}`,
          style: IMAGE,
          loading: 'lazy',
        }))
      } else if (failureText !== undefined) {
        children.push(h('div', { key: 'error', style: ERROR }, failureText))
      } else {
        children.push(h('div', { key: 'hint', style: HINT }, hint))
      }
      const footerParts = []
      if (reference !== undefined && reference.width > 0) footerParts.push(`${reference.width}×${reference.height}`)
      const size = reference === undefined ? '' : formatBytes(reference.bytes)
      if (size !== '') footerParts.push(size)
      if (facts !== undefined) footerParts.push(t(facts.source))
      if (footerParts.length > 0) {
        children.push(h('div', { key: 'footer', style: FOOTER }, footerParts.join(' · ')))
      }
      return h('div', { style: CONTAINER }, children)
    }

    return {
      inject: ['slots', 'locale'],
      /**
       * Register the localized card for the raw_to_png wire name.
       * @param {object} ctx - Client root context.
       * @returns {void}
       */
      apply(ctx) {
        let t = (key) => EN[key] ?? key
        try {
          ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'raw2img: dictionary')
          if (typeof ctx.locale.bind === 'function') t = ctx.locale.bind(NS)
        } catch (error) {
          console.warn('raw2img: locale dictionary unavailable', error)
        }
        const Card = (props) => renderCard(props, t)
        ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
          name: 'tool.call.toolview',
          key: 'raw_to_png',
          locale: NS,
        }, Card))
      },
    }
  },
})
