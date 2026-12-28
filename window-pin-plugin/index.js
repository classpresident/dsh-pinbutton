/**
 * Host half of the Windows titlebar pin.
 *
 * The renderer asks the loopback-only DSH host for the window's topmost state
 * and toggles it through two authenticated routes. The host changes only the
 * topmost bit of the primary DeepSeek Harness window with Win32's SetWindowPos;
 * it never moves, resizes, or activates the window.
 */
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const STATE_PATH = '/dsh-window-pin/state'
const TOGGLE_PATH = '/dsh-window-pin/toggle'
const TOGGLE_HEADER = 'x-dsh-window-pin'

const GWL_EXSTYLE = -20
const WS_EX_TOPMOST = 0x00000008
const GW_OWNER = 4
const HWND_TOPMOST = -1n
const HWND_NOTOPMOST = -2n
const SWP_NOSIZE = 0x0001
const SWP_NOMOVE = 0x0002
const SWP_NOACTIVATE = 0x0010

export const inject = ['webServer']

/**
 * DSH Desktop bundles Koffi for its own desktop-host. Resolve that copy from
 * the installation anchor instead of requiring a second native dependency.
 */
function loadKoffi() {
  const req = createRequire(import.meta.url)
  try {
    return req('koffi')
  } catch {
    // The profile plugin lives outside the installation, so try the known
    // installation anchors below.
  }
  const candidates = []
  const installDir = process.env.DSH_INSTALL_DIR
  if (typeof installDir === 'string' && installDir !== '') {
    candidates.push(resolve(installDir, '..', '..', 'koffi', 'index.cjs'))
  }
  const executableDir = dirname(process.execPath)
  candidates.push(
    join(executableDir, 'resources', 'app.asar', 'dsh', 'node_modules', 'koffi', 'index.cjs'),
    join(executableDir, 'resources', 'app.asar.unpacked', 'dsh', 'node_modules', 'koffi', 'index.cjs'),
    join(executableDir, 'resources', 'app', 'dsh', 'node_modules', 'koffi', 'index.cjs'),
  )
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue
    try {
      return req(candidate)
    } catch {
      // Try the next installation layout before giving up.
    }
  }
  throw new Error('window-pin: the Koffi runtime bundled with DSH could not be loaded')
}

function createWindowApi() {
  const koffi = loadKoffi()
  const user32 = koffi.load('user32.dll')
  // Koffi type names are process-global. The plugin is hot-reloadable, so give
  // each load its own struct name instead of colliding with the previous one.
  const counterKey = Symbol.for('@local/window-pin/rect-version')
  const version = (globalThis[counterKey] ?? 0) + 1
  globalThis[counterKey] = version
  const rectTypeName = `DshWindowPinRect${version}`
  koffi.struct(rectTypeName, {
    left: 'int',
    top: 'int',
    right: 'int',
    bottom: 'int',
  })
  const FindWindowExW = user32.func('void * __stdcall FindWindowExW(void *parent, void *after, const char16_t *cls, const char16_t *title)')
  const GetWindowTextLengthW = user32.func('int __stdcall GetWindowTextLengthW(void *hwnd)')
  const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(void *hwnd, _Out_ uint16_t *buffer, int maxCount)')
  const GetWindow = user32.func('void * __stdcall GetWindow(void *hwnd, uint command)')
  const GetWindowRect = user32.func(`bool __stdcall GetWindowRect(void *hwnd, _Out_ ${rectTypeName} *rect)`)
  const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(void *hwnd)')
  const GetWindowLongW = user32.func('uint32_t __stdcall GetWindowLongW(void *hwnd, int index)')
  const SetWindowPos = user32.func('bool __stdcall SetWindowPos(void *hwnd, void *after, int x, int y, int width, int height, uint flags)')

  /** Read the full window title only for Electron top-level windows. */
  function titleOf(hwnd) {
    const length = GetWindowTextLengthW(hwnd)
    if (length <= 0) return ''
    const buffer = Buffer.alloc((length + 1) * 2)
    const copied = GetWindowTextW(hwnd, buffer, length + 1)
    return copied > 0 ? koffi.decode(buffer, 'char16', copied) : ''
  }

  /**
   * Find the primary unowned DSH window. Area prefers the workspace window
   * over any transient title-bearing dialog; visibility prefers the shown one.
   */
  function findMainWindow() {
    let best = null
    let bestScore = -1
    let previous = null
    for (;;) {
      const hwnd = FindWindowExW(null, previous, 'Chrome_WidgetWin_1', null)
      if (!hwnd) break
      previous = hwnd
      if (GetWindow(hwnd, GW_OWNER)) continue
      const title = titleOf(hwnd)
      if (!title.includes('DeepSeek Harness')) continue
      let area = 0
      const rect = {}
      if (GetWindowRect(hwnd, rect)) {
        area = Math.max(0, rect.right - rect.left) * Math.max(0, rect.bottom - rect.top)
      }
      const score = area + (IsWindowVisible(hwnd) ? 2 ** 50 : 0)
      if (score > bestScore) {
        best = hwnd
        bestScore = score
      }
    }
    return best
  }

  function isTopmost(hwnd) {
    return (GetWindowLongW(hwnd, GWL_EXSTYLE) & WS_EX_TOPMOST) === WS_EX_TOPMOST
  }

  return {
    state() {
      const hwnd = findMainWindow()
      if (!hwnd) return { ok: false, error: 'window-not-found' }
      return { ok: true, topmost: isTopmost(hwnd) }
    },
    toggle() {
      const hwnd = findMainWindow()
      if (!hwnd) return { ok: false, error: 'window-not-found' }
      const before = isTopmost(hwnd)
      const desired = !before
      // These three standard flags leave size, position, and focus untouched.
      const flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE
      const applied = SetWindowPos(
        hwnd,
        desired ? HWND_TOPMOST : HWND_NOTOPMOST,
        0, 0, 0, 0,
        flags,
      )
      if (!applied) return { ok: false, error: `set-topmost-failed-${koffi.errno()}` }
      const topmost = isTopmost(hwnd)
      if (topmost !== desired) return { ok: false, error: 'topmost-not-applied' }
      return { ok: true, topmost }
    },
  }
}

function createPinService(ctx) {
  let queue = Promise.resolve()
  let windowApi
  let unavailableReason

  try {
    windowApi = createWindowApi()
  } catch (error) {
    unavailableReason = 'native-runtime-unavailable'
    ctx.logger?.warn?.('window-pin: %s', error instanceof Error ? error.message : String(error))
  }

  function invoke(action) {
    const run = queue.then(async () => {
      if (windowApi === undefined) return { ok: false, error: unavailableReason }
      try {
        return action === 'toggle' ? windowApi.toggle() : windowApi.state()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        ctx.logger?.warn?.('window-pin: native call failed: %s', message)
        return { ok: false, error: 'native-call-failed' }
      }
    })
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  return { invoke }
}

function sendJson(res, status, body, extraHeaders = {}) {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  res.end(JSON.stringify(body))
}

/**
 * Register the two authenticated loopback routes through DSH's own WebServer.
 * @param {import('@deepseek-ai/cordis').Context} ctx - active Host context.
 */
export function apply(ctx) {
  if (process.platform !== 'win32') return
  const pin = createPinService(ctx)

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: STATE_PATH,
    auth: 'required',
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' }, { allow: 'GET, HEAD' })
        return
      }
      const result = await pin.invoke('state')
      sendJson(res, result.ok ? 200 : 503, result)
    },
  }), 'window-pin: state route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: TOGGLE_PATH,
    auth: 'required',
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' }, { allow: 'POST' })
        return
      }
      // A custom header cannot be attached by a cross-origin HTML form. DSH's
      // Connection fence still validates the authenticated host and origin.
      if (req.headers[TOGGLE_HEADER] !== '1') {
        sendJson(res, 403, { ok: false, error: 'missing-request-marker' })
        return
      }
      const result = await pin.invoke('toggle')
      sendJson(res, result.ok ? 200 : 503, result)
    },
  }), 'window-pin: toggle route')
}
