window.__ModuleLoader__.load({
  id: '@local/window-pin',
  factory(require) {
    const React = require('react')
    const { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } = React
    const h = React.createElement

    const NS = 'windowPin'
    const STATE_URL = '/dsh-window-pin/state'
    const TOGGLE_URL = '/dsh-window-pin/toggle'
    const DEFAULT_CONTROLS_WIDTH = 138

    const zh = {
      pin: '置顶',
      unpin: '取消置顶',
      failed: '置顶切换失败，请重试',
    }
    const en = {
      pin: 'Always on top',
      unpin: 'Stop always on top',
      failed: 'Could not change always-on-top. Try again.',
    }

    const STYLE_TEXT = `
.dsh-window-pin-root {
  display: none;
  position: fixed;
  top: 0;
  right: 138px;
  z-index: 100;
  width: 46px;
  height: var(--dsh-windows-titlebar-height, 40px);
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  -webkit-app-region: no-drag;
  -webkit-user-select: none;
  user-select: none;
  pointer-events: auto;
}
html[data-windows-titlebar]:not([data-fullscreen]) .dsh-window-pin-root {
  display: flex;
}
.dsh-window-pin-button {
  appearance: none;
  -webkit-appearance: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  line-height: 1;
  cursor: default;
  outline: none;
  -webkit-app-region: no-drag;
  transition: background-color 120ms ease, color 120ms ease;
}
.dsh-window-pin-button:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
}
.dsh-window-pin-button:active:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-pressed, var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.18)));
}
.dsh-window-pin-button[aria-pressed='true'] {
  color: var(--dsw-alias-state-business-primary);
}
.dsh-window-pin-button[aria-pressed='true']:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent);
}
.dsh-window-pin-button[aria-pressed='true']:active:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 18%, transparent);
}
.dsh-window-pin-button:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: -3px;
}
.dsh-window-pin-button:disabled {
  opacity: 0.55;
}
.dsh-window-pin-glyph {
  display: block;
  width: 22px;
  height: 22px;
  overflow: visible;
  pointer-events: none;
}
.dsh-window-pin-body {
  fill: transparent;
  transition: fill 120ms ease;
}
.dsh-window-pin-button[aria-pressed='true'] .dsh-window-pin-body {
  fill: currentColor;
}
.dsh-window-pin-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (prefers-reduced-motion: reduce) {
  .dsh-window-pin-button,
  .dsh-window-pin-body {
    transition: none;
  }
}
`

    function PinStyle() {
      return h('style', { 'data-dsh-window-pin-style': '' }, STYLE_TEXT)
    }

    function PinGlyph() {
      return h('svg', {
        className: 'dsh-window-pin-glyph',
        viewBox: '0 0 20 20',
        width: 22,
        height: 22,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.45,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('path', { className: 'dsh-window-pin-body', d: 'M6.8 3H13.2V6.8L15.8 9.8H4.2L6.8 6.8Z' }),
      h('path', { d: 'M5.5 3H14.5' }),
      h('path', { d: 'M10 9.8V16.8' }))
    }

    function readJson(response) {
      return response.json().catch(() => ({})).then((value) => {
        if (!response.ok || value === null || typeof value !== 'object' || value.ok !== true) {
          const reason = value !== null && typeof value === 'object' && typeof value.error === 'string'
            ? value.error
            : `http-${response.status}`
          throw new Error(reason)
        }
        return value
      })
    }

    function readControlsWidth() {
      const overlay = typeof navigator === 'undefined' ? undefined : navigator.windowControlsOverlay
      if (overlay === undefined || overlay === null || overlay.visible !== true) return DEFAULT_CONTROLS_WIDTH
      try {
        const area = overlay.getTitlebarAreaRect()
        const width = Math.round(window.innerWidth - area.right)
        return width > 0 ? width : DEFAULT_CONTROLS_WIDTH
      } catch {
        return DEFAULT_CONTROLS_WIDTH
      }
    }

    /**
     * A single control pinned to the right edge of Chromium's titlebar area,
     * immediately to the left of the native minimize/maximize/close buttons.
     */
    function WindowPin(props) {
      const { t } = props
      const [status, setStatus] = useState('loading')
      const [topmost, setTopmost] = useState(false)
      const [busy, setBusy] = useState(false)
      const [failed, setFailed] = useState(false)
      const [controlsWidth, setControlsWidth] = useState(DEFAULT_CONTROLS_WIDTH)
      const busyRef = useRef(false)
      const mountedRef = useRef(true)
      const requestRef = useRef(0)

      const refresh = useCallback(async () => {
        if (!mountedRef.current) return
        const request = ++requestRef.current
        try {
          const value = await fetch(STATE_URL, {
            method: 'GET',
            cache: 'no-store',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          }).then(readJson)
          if (!mountedRef.current || request !== requestRef.current) return
          setTopmost(value.topmost === true)
          setStatus('ready')
          setFailed(false)
        } catch {
          if (!mountedRef.current || request !== requestRef.current) return
          // Keep a previously working control usable after a transient query
          // failure; an initial failure simply hides the button.
          setStatus((current) => current === 'loading' ? 'unavailable' : current)
        }
      }, [])

      useEffect(() => {
        mountedRef.current = true
        if (document.documentElement.dataset.platform === 'win32') void refresh()
        return () => {
          mountedRef.current = false
          requestRef.current += 1
        }
      }, [refresh])

      useEffect(() => {
        if (document.documentElement.dataset.platform !== 'win32') return undefined
        const onFocus = () => {
          if (!busyRef.current) void refresh()
        }
        window.addEventListener('focus', onFocus)
        return () => window.removeEventListener('focus', onFocus)
      }, [refresh])

      useLayoutEffect(() => {
        if (document.documentElement.dataset.platform !== 'win32') return undefined
        const update = () => setControlsWidth(readControlsWidth())
        update()
        const overlay = navigator.windowControlsOverlay
        overlay?.addEventListener?.('geometrychange', update)
        window.addEventListener('resize', update)
        return () => {
          overlay?.removeEventListener?.('geometrychange', update)
          window.removeEventListener('resize', update)
        }
      }, [])

      const toggle = useCallback(async () => {
        if (busyRef.current) return
        busyRef.current = true
        setBusy(true)
        setFailed(false)
        const request = ++requestRef.current
        try {
          const value = await fetch(TOGGLE_URL, {
            method: 'POST',
            cache: 'no-store',
            credentials: 'same-origin',
            headers: {
              accept: 'application/json',
              'x-dsh-window-pin': '1',
            },
          }).then(readJson)
          if (!mountedRef.current) return
          if (request === requestRef.current) {
            setTopmost(value.topmost === true)
            setStatus('ready')
          }
        } catch {
          if (mountedRef.current) setFailed(true)
        } finally {
          busyRef.current = false
          if (mountedRef.current) setBusy(false)
        }
      }, [])

      if (status === 'unavailable') return null

      const label = busy
        ? (topmost ? t('unpin') : t('pin'))
        : failed ? t('failed') : topmost ? t('unpin') : t('pin')
      const button = h('button', {
        type: 'button',
        className: 'dsh-window-pin-button',
        'aria-label': label,
        'aria-pressed': topmost ? 'true' : 'false',
        'aria-busy': busy ? 'true' : undefined,
        'data-dsh-window-pin-button': '',
        'data-pinned': topmost ? 'true' : 'false',
        title: label,
        disabled: status !== 'ready' || busy,
        onClick: toggle,
        // Like the native caption buttons, a pointer press must not pull
        // keyboard focus away from an editor. Keyboard Tab activation remains.
        onPointerDown: (event) => { event.preventDefault() },
        onMouseDown: (event) => { event.preventDefault() },
      }, h(PinGlyph, null))

      return h(Fragment, null,
        h(PinStyle, null),
        h('div', {
          className: 'dsh-window-pin-root',
          'data-dsh-window-pin': '',
          style: { right: `${controlsWidth}px` },
        },
        button,
        h('span', { className: 'dsh-window-pin-sr', role: 'status', 'aria-live': 'polite' },
          failed ? t('failed') : '')))
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'window-pin: dictionaries')
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'window-pin',
        order: 100,
        locale: NS,
      }, WindowPin))
    }

    return {
      inject: ['slots', 'locale'],
      apply,
    }
  },
})
