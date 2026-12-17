#!/usr/bin/env node
// caught-on-cam runner: quiet browser tests and before/after videos. Run it, don't read it: `qa.mjs help`.
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const HELP = `qa.mjs setup                              install Playwright + Chromium in ~/.cache/caught-on-cam
qa.mjs look  <url> [--grep text]          list the page's controls (short)
qa.mjs test  <scenario.mjs> --url <url>   run checks, no video
qa.mjs proof <scenario.mjs> [options]     record before.mp4 and after.mp4
  Servers already running:  --before <url> --after <url>
  Or let it run both:       --serve "cmd {port}" [--base main] [--prepare "cmd"] [--link a,b]
  One side-by-side video too: --compare
  New feature (after only): --after-only with --after <url> or --serve
Shared: --size 1280x720  --out .qa-proof/<name>  --verbose
--prepare and --serve run in each version's folder with QA_SIDE=before|after and PORT set.`

const CACHE = path.join(os.homedir(), '.cache', 'caught-on-cam')
const BOOL = new Set(['verbose', 'after-only', 'compare'])
const opt = {}, pos = []
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) { pos.push(argv[i]); continue }
  const k = argv[i].slice(2)
  if (BOOL.has(k)) opt[k] = true
  else if (argv[i + 1] === undefined) die(`--${k} needs a value`)
  else opt[k] = argv[++i]
}
const cmd = pos.shift()
const cleanups = []
let cleaned = false
function cleanup() { if (cleaned) return; cleaned = true; for (const f of cleanups.reverse()) try { f() } catch {} }
process.on('exit', cleanup)
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130))
function die(msg) { console.error('ERROR ' + msg); process.exit(2) }
const short = (e) => String(e?.message ?? e).replace(/\x1b\[[0-9;]*m/g, '').split('\n').map((l) => l.trim())
  .filter((l) => l && !/^(Call log|- |at )/.test(l)).slice(0, 4).join(' | ').slice(0, 300)
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o })
const git = (...a) => { const r = sh('git', a); if (r.status) die(`git ${a[0]}: ${r.stderr.trim().slice(0, 200)}`); return r.stdout.trim() }

function loadPlaywright() {
  for (const base of [process.cwd(), CACHE]) {
    const req = createRequire(path.join(base, 'x.js'))
    for (const name of ['playwright/test', '@playwright/test']) try { return req(name) } catch {}
  }
  die(`Playwright not found. Run: node ${process.argv[1]} setup`)
}
async function launch(pw, o = {}) {
  try { return await pw.chromium.launch(o) } catch (e) {
    try { return await pw.chromium.launch({ ...o, channel: 'chrome' }) } catch { die(`no browser (${short(e)}). Run: node ${process.argv[1]} setup`) }
  }
}
const [W, H] = (opt.size ?? '1280x720').split('x').map(Number)
if (!(W > 0 && H > 0)) die('--size must look like 1280x720')

// Caption and cursor live in a closed shadow root, so the scenario's locators never match them.
function overlay(badge) {
  if (window !== window.top) return
  let host, ui
  const mount = () => {
    if (!document.documentElement) return
    if (!host) {
      host = document.createElement('div')
      host.setAttribute('aria-hidden', 'true')
      host.popover = 'manual'
      host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100vh;background:none;border:0;padding:0;margin:0;pointer-events:none;overflow:hidden;z-index:2147483647'
      const root = host.attachShadow({ mode: 'closed' })
      const el = (css) => { const d = document.createElement('div'); d.style.cssText = css; root.append(d); return d }
      const font = 'font:600 17px/1.35 system-ui,sans-serif;color:#fff;'
      ui = {
        badge: el(font + 'position:absolute;top:10px;left:50%;transform:translateX(-50%);padding:5px 12px;border-radius:6px;letter-spacing:.05em;display:none'),
        text: el(font + 'position:absolute;bottom:18px;left:50%;transform:translateX(-50%);max-width:88vw;padding:9px 16px;border-radius:8px;display:none'),
        cur: el('position:absolute;left:-60px;top:-60px;width:20px;height:20px;border-radius:50%;background:rgba(37,99,235,.45);border:2px solid #fff;box-shadow:0 0 0 1px #1e3a8a;transform:translate(-50%,-50%);transition:left .2s,top .2s,width .12s,height .12s'),
      }
    }
    if (!host.isConnected) document.documentElement.append(host)
    try { if (host.matches(':popover-open')) host.hidePopover(); host.showPopover() } catch {}
  }
  addEventListener('pointermove', (e) => { mount(); ui.cur.style.left = e.clientX + 'px'; ui.cur.style.top = e.clientY + 'px' }, true)
  addEventListener('pointerdown', () => { if (ui) ui.cur.style.width = ui.cur.style.height = '34px' }, true)
  addEventListener('pointerup', () => setTimeout(() => { if (ui) ui.cur.style.width = ui.cur.style.height = '20px' }, 180), true)
  const label = () => {
    mount()
    if (ui && badge) { ui.badge.textContent = badge; ui.badge.style.display = 'block'; ui.badge.style.background = badge === 'BEFORE' ? '#b45309' : '#1d4ed8' }
  }
  // Label every page as soon as it exists, so the video's first frame already has it.
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', label, true); else label()
  window.__qaShow = ({ text, state }) => {
    label()
    if (!ui) return
    if (text) { ui.text.textContent = text; ui.text.style.display = 'block'; ui.text.style.background = { ok: '#15803d', bad: '#b91c1c' }[state] ?? 'rgba(17,24,39,.92)' }
  }
}

async function run(pw, file, url, { video, badge } = {}) {
  selfIgnore()
  let mod
  try { mod = await import(pathToFileURL(path.resolve(file)).href) } catch (e) { die(`cannot load scenario: ${short(e)}`) }
  if (typeof mod.default !== 'function') die('scenario must `export default async ({ page, step, check, expect }) => {}`')
  const expect = pw.expect.configure({ timeout: video ? 2500 : 4000 })
  const browser = await launch(pw, { slowMo: video ? 550 : 0 })
  const res = { checks: 0, failed: [], broke: null, noise: [], log: [], trim: 0 }
  const ctxOpt = { baseURL: url, viewport: { width: W, height: H }, deviceScaleFactor: 1 }
  let ctx
  const t0 = Date.now()
  try {
    if (mod.setup) { // off camera
      const c = await browser.newContext(ctxOpt)
      c.setDefaultTimeout(10000)
      try { await mod.setup({ page: await c.newPage(), expect, url }); ctxOpt.storageState = await c.storageState({ indexedDB: true }) }
      catch (e) { res.broke = { name: 'setup', why: short(e) }; return res }
      finally { await c.close() }
    }
    ctx = await browser.newContext({ ...ctxOpt, ...(video && { recordVideo: { dir: video, size: { width: W, height: H } } }) })
    ctx.setDefaultTimeout(10000)
    if (video) await ctx.addInitScript(overlay, badge)
    const started = Date.now()
    const page = await ctx.newPage()
    page.once('load', () => { res.trim = (Date.now() - started) / 1000 })
    page.on('pageerror', (e) => res.noise.push('js: ' + short(e)))
    page.on('response', (r) => r.status() >= 500 && res.noise.push(`http ${r.status()}: ${new URL(r.url()).pathname}`))
    let caption = null
    const paint = () => page.evaluate((a) => window.__qaShow?.(a), caption).catch(() => {})
    const show = async (text, state) => { if (video) { caption = { text, state }; await paint() } }
    if (video) page.on('domcontentloaded', () => { if (caption) paint() }) // captions survive page changes
    // Announce, let the viewer read, then act.
    const read = () => page.waitForTimeout(Math.min(2400, Math.max(1100, (caption?.text.length ?? 0) * 45)))
    if (video) {
      const goto = page.goto.bind(page)
      let first = true
      page.goto = async (...a) => { const r = await goto(...a); if (first) { first = false; await read() } return r }
    }
    const stop = Symbol('stop')
    const act = (isCheck) => async (name, fn) => {
      await show(name)
      if (video && page.url() !== 'about:blank') await read() // before the first page there is nothing to see yet
      try {
        await fn()
        if (isCheck) res.checks++
        res.log.push(`ok   ${name}`)
        await show((isCheck ? '✓ ' : '') + name, isCheck ? 'ok' : undefined)
        if (video) await page.waitForTimeout(isCheck ? 1100 : 700)
      } catch (e) {
        if (e === stop) throw e
        const shot = path.join(outDir(file), `fail-${badge?.toLowerCase() ?? 'test'}-${res.failed.length + 1}.png`)
        if (!video) await page.screenshot({ path: shot }).catch(() => {})
        const f = { name, why: short(e), shot: video ? null : path.relative('.', shot) }
        res.log.push(`FAIL ${name}`)
        await show('✗ ' + name, 'bad')
        if (video) await page.waitForTimeout(2200)
        if (isCheck) { res.checks++; res.failed.push(f); if (video) throw stop } else { res.broke = f; throw stop }
      }
    }
    try { await mod.default({ page, context: ctx, step: act(false), check: act(true), expect, url }) }
    catch (e) { if (e !== stop) res.broke = { name: 'outside step/check', why: short(e) } }
    if (video) { await page.waitForTimeout(700); res.raw = await page.video().path() }
    return res
  } finally { await ctx?.close().catch(() => {}); await browser.close(); res.secs = ((Date.now() - t0) / 1000).toFixed(1) }
}

function outDir(file) {
  const dir = path.resolve(opt.out ?? path.join('.qa-proof', path.basename(file).replace(/\.m?js$/, '')))
  fs.mkdirSync(dir, { recursive: true })
  return dir
}
function selfIgnore() {
  const f = path.resolve('.qa-proof', '.gitignore')
  if (fs.existsSync(path.dirname(f)) && !fs.existsSync(f)) fs.writeFileSync(f, '*\n')
}
function report(r, label = '') {
  if (opt.verbose) r.log.forEach((l) => console.log('  ' + l))
  const p = label && label + ' '
  if (r.broke) console.log(`${p}BROKE at "${r.broke.name}": ${r.broke.why}${r.broke.shot ? `\n  ${r.broke.shot}` : ''}`)
  for (const f of r.failed) console.log(`${p}FAIL "${f.name}": ${f.why}${f.shot ? `\n  ${f.shot}` : ''}`)
  if (!r.broke && !r.failed.length) console.log(`${p}PASS ${r.checks} check(s) in ${r.secs}s`)
  const noise = [...new Set(r.noise)]
  if (noise.length) console.log(`${p}page errors (${noise.length}): ${noise.slice(0, 3).join(' ; ')}`)
}

const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) }) })
async function serve(dir, side) {
  const port = await freePort()
  const env = { ...process.env, QA_SIDE: side, PORT: String(port) }
  if (opt.prepare) {
    const r = sh('sh', ['-c', opt.prepare], { cwd: dir, env })
    if (r.status) die(`--prepare failed (${side}): ${(r.stderr || r.stdout).trim().split('\n').slice(-4).join(' | ').slice(0, 400)}`)
  }
  const logFile = path.join(os.tmpdir(), `caught-on-cam-${process.pid}-${side}.log`)
  const log = fs.openSync(logFile, 'w')
  cleanups.push(() => fs.rmSync(logFile, { force: true }))
  const child = spawn('sh', ['-c', opt.serve.replaceAll('{port}', port)], { cwd: dir, env, detached: true, stdio: ['ignore', log, log] })
  let dead = false
  child.on('exit', () => { dead = true })
  const kill = () => { try { process.kill(-child.pid, 'SIGTERM') } catch {} }
  cleanups.push(kill)
  const url = `http://localhost:${port}`
  for (let i = 0; i < 180; i++) {
    try { await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) }); return { url, kill } } catch {}
    if (dead) break
    await new Promise((r) => setTimeout(r, 500))
  }
  die(`server did not start (${side}): ${fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-5).join(' | ').slice(0, 500)}`)
}
function baseTree() {
  const root = git('rev-parse', '--show-toplevel')
  const base = opt.base ?? (['origin/HEAD', 'main', 'master'].find((b) => sh('git', ['rev-parse', '-q', '--verify', b]).status === 0) ?? 'HEAD')
  const sha = git('merge-base', base, 'HEAD')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'caught-on-cam-'))
  const tree = path.join(tmp, 'before')
  git('worktree', 'add', '--detach', '-q', tree, sha)
  cleanups.push(() => { sh('git', ['-C', root, 'worktree', 'remove', '--force', tree]); fs.rmSync(tmp, { recursive: true, force: true }) })
  const links = opt.link !== undefined ? opt.link.split(',').filter(Boolean) : [...new Set(['.env', 'node_modules', '.venv', 'venv'].flatMap((l) => [l, path.join(path.relative(root, fs.realpathSync('.')), l)]))]
  for (const l of links) {
    const src = path.join(root, l), dst = path.join(tree, l)
    if (fs.existsSync(src) && !fs.existsSync(dst)) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.symlinkSync(src, dst) }
  }
  return { dir: path.join(tree, path.relative(root, fs.realpathSync('.'))), sha: sha.slice(0, 8) }
}

const hasFfmpeg = () => sh('ffmpeg', ['-version']).status === 0
let encoder // Fedora's stock ffmpeg has no libx264
function encArgs() {
  if (encoder === undefined) {
    const list = sh('ffmpeg', ['-v', 'error', '-encoders']).stdout ?? ''
    encoder = ['libx264', 'libopenh264', 'libvpx-vp9', 'libvpx'].find((e) => list.includes(` ${e} `)) ?? null
  }
  if (!encoder) return null
  if (encoder === 'libx264') return { ext: 'mp4', a: ['-c:v', encoder, '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'] }
  if (encoder === 'libopenh264') return { ext: 'mp4', a: ['-c:v', encoder, '-b:v', '2M', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'] }
  return { ext: 'webm', a: ['-c:v', encoder, '-b:v', '1500k'] }
}
function ff(args) { const r = sh('ffmpeg', ['-v', 'error', '-y', ...args]); if (r.status) die('ffmpeg: ' + r.stderr.trim().slice(0, 300)) }
function finish(r, dir, name) {
  const enc = hasFfmpeg() && encArgs()
  if (!enc) { const out = path.join(dir, name + '.webm'); fs.copyFileSync(r.raw, out); return out }
  const out = path.join(dir, `${name}.${enc.ext}`)
  ff(['-i', r.raw, '-ss', r.trim.toFixed(2), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', ...enc.a, '-an', out])
  return out
}
const secs = (f) => Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).stdout) || 0

async function proof(file) {
  const pw = loadPlaywright()
  const dir = outDir(file)
  for (const f of fs.readdirSync(dir)) if (/^(before|after|compare|check|pr|fail-.*)\.(mp4|webm|png|md)$/.test(f)) fs.rmSync(path.join(dir, f))
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), 'caught-on-cam-raw-'))
  cleanups.push(() => fs.rmSync(raw, { recursive: true, force: true }))
  const sides = opt['after-only'] ? ['after'] : ['before', 'after']
  const out = {}, res = {}
  // One side at a time, so both can use the same database or cache.
  for (const side of sides) {
    let srv = { url: opt[side], kill() {} }
    if (!srv.url) {
      if (!opt.serve) die(`need --${side} <url> or --serve "cmd {port}"`)
      const t = side === 'before' ? baseTree() : { dir: process.cwd() }
      if (t.sha) console.log(`before = ${t.sha}`)
      srv = await serve(t.dir, side)
    }
    const r = res[side] = await run(pw, file, srv.url, { video: raw, badge: side.toUpperCase() })
    srv.kill()
    report(r, side.toUpperCase())
    if (r.raw) out[side] = finish(r, dir, side)
  }
  let bad = ''
  if (res.after.broke || res.after.failed.length) bad = 'AFTER does not pass, so the change is not proven.'
  else if (!res.after.checks) bad = 'the scenario has no check().'
  else if (res.before?.broke) bad = 'BEFORE broke in a step, not in a check, so it does not show the bug. Fix the scenario or the base server.'
  else if (res.before && !res.before.failed.length) bad = 'BEFORE passes too: the checks miss the bug, or the base already has the fix (try --base <older commit>).'

  if (hasFfmpeg()) {
    const ends = sides.filter((s) => out[s]).map((s) => {
      const p = path.join(raw, s + '.png'); ff(['-ss', Math.max(0, secs(out[s]) - 0.8).toFixed(2), '-i', out[s], '-frames:v', '1', '-vf', 'scale=640:-2', p]); return p
    })
    const check = path.join(dir, 'check.png')
    if (ends.length === 2) ff(['-i', ends[0], '-i', ends[1], '-filter_complex', 'hstack', check])
    else if (ends.length) fs.copyFileSync(ends[0], check)
    const enc = encArgs()
    if (opt.compare && out.before && out.after && enc) {
      const a = secs(out.before), b = secs(out.after), max = Math.max(a, b) + 0.5
      const pad = (i, d) => `[${i}:v]fps=25,scale=${W > 960 ? 960 : W}:-2,tpad=stop_mode=clone:stop_duration=${(max - d).toFixed(2)}[v${i}]`
      out.compare = path.join(dir, 'compare.' + enc.ext)
      ff(['-i', out.before, '-i', out.after, '-filter_complex', `${pad(0, a)};${pad(1, b)};[v0][v1]hstack`, ...enc.a, out.compare])
    }
    console.log('look at: ' + path.relative('.', check))
  }
  for (const f of Object.values(out)) {
    const mb = fs.statSync(f).size / 1048576
    console.log(`${path.relative('.', f)} ${mb.toFixed(1)}MB${mb > 10 ? ' (over the 10MB limit of free GitHub plans)' : ''}`)
  }
  if (bad) { console.log('NOT PROVEN: ' + bad); process.exit(1) }
  const body = Object.entries(out).filter(([s]) => s !== 'compare').map(([s, f]) => `### ${s[0].toUpperCase() + s.slice(1)}\n\n![${s}](${f})\n`).join('\n')
  fs.writeFileSync(path.join(dir, 'pr.md'), body)
  console.log(`${res.before ? 'PROVEN' : 'PASSED (no before)'}. PR text: ${path.relative('.', path.join(dir, 'pr.md'))}`)
}

if (cmd === 'setup') {
  fs.mkdirSync(CACHE, { recursive: true })
  if (!fs.existsSync(path.join(CACHE, 'package.json'))) fs.writeFileSync(path.join(CACHE, 'package.json'), '{"private":true}')
  for (const [c, a] of [['npm', ['install', '--silent', '--no-fund', '--no-audit', 'playwright']], ['npx', ['playwright', 'install', 'chromium']]]) {
    const r = sh(c, a, { cwd: CACHE }); if (r.status) die(`${c} ${a.join(' ')}: ${(r.stderr || r.stdout).trim().slice(-400)}`)
  }
  console.log('ready' + (hasFfmpeg() ? '' : ' (no ffmpeg: videos stay .webm, and --compare is unavailable)'))
} else if (cmd === 'look') {
  if (!pos[0]) die('look needs a url')
  const browser = await launch(loadPlaywright())
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H } })
    const r = await page.goto(pos[0], { timeout: 20000 })
    await page.waitForTimeout(400)
    const all = (await page.locator('body').ariaSnapshot()).split('\n').map((l) => l.trim().replace(/^- /, '').replace(/:$/, ''))
      .filter((l) => /^(button|link|textbox|searchbox|checkbox|radio|combobox|switch|slider|spinbutton|tab|menuitem|heading|alert|status|dialog)\b/.test(l))
    const lines = [...new Set(all)].filter((l) => !opt.grep || l.toLowerCase().includes(opt.grep.toLowerCase()))
    console.log(`${r?.status() ?? ''} ${page.url()} "${await page.title()}"`)
    lines.slice(0, 40).forEach((l) => console.log(l.slice(0, 120)))
    if (lines.length > 40) console.log(`+${lines.length - 40} more, use --grep`)
  } catch (e) { console.log('ERROR ' + short(e)); process.exitCode = 2 } finally { await browser.close() }
} else if (cmd === 'test') {
  if (!pos[0] || !opt.url) die('test needs <scenario.mjs> --url <url>')
  const r = await run(loadPlaywright(), pos[0], opt.url)
  report(r)
  if (!r.broke && !r.checks) console.log('warning: no check() in this scenario')
  process.exit(r.broke ? 2 : r.failed.length ? 1 : 0)
} else if (cmd === 'proof') {
  if (!pos[0]) die('proof needs <scenario.mjs>')
  await proof(pos[0]); process.exit(0)
} else { console.log(HELP); process.exit(cmd && cmd !== 'help' ? 2 : 0) }
