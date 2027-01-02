import {describe, it, expect} from 'vitest';
import {spawn, type ChildProcess} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

process.env.DIVTARA_TEST_DB = 'memory';

import {createApiRouter} from '../api/index.ts';
import {setConsoleTokenVerifierForTest} from '../api/console/dataAuth.ts';

const ROOT_DIR = process.cwd();
const INDEX_CSS_PATH = path.join(ROOT_DIR, 'src', 'index.css');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

function findChromeBinary(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

// ---------------------------------------------------------------------------
// WCAG 2.1 Contrast Utilities
// ---------------------------------------------------------------------------

function srgbChannelToLinear(c255: number): number {
  const s = c255 / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance(r: number, g: number, b: number): number {
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const parts = clean.match(/../g);
  if (!parts || parts.length !== 3) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return [parseInt(parts[0], 16), parseInt(parts[1], 16), parseInt(parts[2], 16)];
}

function contrastRatioHex(fgHex: string, bgHex: string): number {
  const [r1, g1, b1] = hexToRgb(fgHex);
  const [r2, g2, b2] = hexToRgb(bgHex);
  const l1 = relativeLuminance(r1, g1, b1);
  const l2 = relativeLuminance(r2, g2, b2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

// ---------------------------------------------------------------------------
// Part A — Static & CSS Ruleset Contract Tests
// ---------------------------------------------------------------------------

describe('Console Form & WCAG AA Contrast Ruleset', () => {
  const css = fs.readFileSync(INDEX_CSS_PATH, 'utf8');

  it('scopes legacy dark-theme input/textarea/select defaults inside @layer base so console and utilities override cleanly', () => {
    expect(css).toMatch(
      /@layer\s+base\s*\{\s*input,\s*textarea,\s*select\s*\{\s*color:\s*#FBF5E6;/m
    );
  });

  it('preserves public website and member app .inp and .ns-input styling untouched', () => {
    expect(css).toContain('.ns-input {');
    expect(css).toContain('background: rgba(11, 12, 40, 0.52);');
    expect(css).toContain('color: #FBF5E6;');
  });

  it('enforces explicit non-inherited dark ink, matching caret, mid-grey placeholder, disabled, autofill, and option styles on .dv-console-root', () => {
    expect(css).toContain('.dv-console-root textarea,');
    expect(css).toContain('.dv-console-root select,');
    expect(css).toContain('.dv-console-root [contenteditable="true"]');
    expect(css).toContain('color: #1B1917;');
    expect(css).toContain('caret-color: #1B1917;');
    expect(css).toContain('-webkit-text-fill-color: #1B1917;');
    expect(css).toContain('.dv-console-root input::placeholder,');
    expect(css).toContain('color: #5E564C;');
    expect(css).toContain('opacity: 1;');
    expect(css).toContain('.dv-console-root textarea:disabled,');
    expect(css).toContain('background-color: #EFECE6;');
    expect(css).toContain('color: #4A433B;');
    expect(css).toContain('.dv-console-root select option,');
    expect(css).toContain('.dv-console-root header.text-white :is(h1, h2, h3, h4)');
  });

  it('enforces explicit high-contrast form ink, caret, placeholder, disabled, and option styles on .dv-console-dark', () => {
    expect(css).toContain('.dv-console-dark textarea,');
    expect(css).toContain('.dv-console-dark select,');
    expect(css).toContain('.dv-console-dark [contenteditable="true"]');
    expect(css).toContain('caret-color: #FBF5E6;');
    expect(css).toContain('.dv-console-dark input::placeholder,');
    expect(css).toContain('color: #A6ABD4;');
    expect(css).toContain('.dv-console-dark textarea:disabled,');
    expect(css).toContain('background-color: #1D2152;');
    expect(css).toContain('color: #D4D7F0;');
    expect(css).toContain('.dv-console-dark select option,');
  });

  it('meets WCAG AAA (>= 7:1) for entered form text and WCAG AA (>= 4.5:1) for placeholders & disabled states on both light and dark console themes', () => {
    expect(contrastRatioHex('#1B1917', '#FFFFFF')).toBeGreaterThanOrEqual(7);
    expect(contrastRatioHex('#1B1917', '#FAF6F0')).toBeGreaterThanOrEqual(7);
    expect(contrastRatioHex('#5E564C', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatioHex('#5E564C', '#FAF6F0')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatioHex('#4A433B', '#EFECE6')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatioHex('#5C5348', '#F4EFE6')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatioHex('#53556F', '#FBF7F0')).toBeGreaterThanOrEqual(4.5);

    expect(contrastRatioHex('#FBF5E6', '#0E1030')).toBeGreaterThanOrEqual(7);
    expect(contrastRatioHex('#FBF5E6', '#161942')).toBeGreaterThanOrEqual(7);
    expect(contrastRatioHex('#A6ABD4', '#0E1030')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatioHex('#A6ABD4', '#161942')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatioHex('#D4D7F0', '#1D2152')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatioHex('#FF8A8E', '#161942')).toBeGreaterThanOrEqual(4.5);
  });
});

// ---------------------------------------------------------------------------
// Part B — Live Headless Chromium WCAG AA Audit Across Every Console Route
// ---------------------------------------------------------------------------

interface ContrastViolation {
  route: string;
  stage: string;
  kind:
    | 'text'
    | 'input-value'
    | 'input-caret'
    | 'input-placeholder'
    | 'input-disabled'
    | 'select-option';
  selector: string;
  sample: string;
  fg: string;
  bg: string;
  ratio: number;
  required: number;
}

function startAuditServer(): Promise<{server: http.Server; baseUrl: string}> {
  const app = express();
  app.use(express.json());

  setConsoleTokenVerifierForTest(async () => ({
    uid: 'owner-test-uid',
    email: 'ankit.iitv@gmail.com',
    emailVerified: true,
    phoneNumber: '+919999999999',
  }));

  // Seeded rich operational records so every console editor, inline form, and modal renders live
  app.post('/api/auth/sync-role', (_req, res) => {
    res.json({isAdmin: true, isGuide: true, role: 'owner', refreshTokenRequired: false});
  });

  app.get('/api/console/data/me', (_req, res) => {
    res.json({
      role: 'owner',
      email: 'ankit.iitv@gmail.com',
      uid: 'owner-test-uid',
      databaseId: 'divyantar-prod',
      canViewSafetyLog: true,
      canManageAccess: true,
      canEraseUsers: true,
      canSubmitFeedback: true,
    });
  });

  app.get('/api/console/counts', (_req, res) => {
    res.json({
      counts: {
        inReviewPacks: 1,
        callsNeedingScheduling: 1,
        pendingWhatsapp: 1,
      },
    });
  });

  app.get('/api/console/packs', (_req, res) => {
    res.json({
      packs: [
        {
          id: 'pack-demo-1',
          uid: 'u-demo-1',
          situation: 'career_growth',
          situationLabel: 'Career switch',
          userStatus: 'Working professional',
          product: 'clarity_pack',
          status: 'in_review',
          writerProvider: 'gemini',
          astroRetried: false,
          droppedNotesCount: 0,
          createdAt: '2026-04-16T11:00:00.000Z',
          updatedAt: '2026-04-16T11:00:00.000Z',
          userNote: 'Considering an offer in Pune.',
          contextChips: ['Role switch', 'Relocation'],
          safetyFlags: [],
          astroNotes: [
            {
              theme: 'Career',
              text: 'Mercury Mahadasha supports analytical roles.',
              factIds: ['dasha.current'],
            },
          ],
          tarotCard: {
            seed: 'seed-12',
            card: 'The Chariot',
            reflection: 'Move forward with clear boundaries.',
          },
          plan: {
            headline: 'Negotiate role scope before accepting the Pune move',
            whatIsHappening: [
              'Your current role has stalled in learning.',
              'The new offer improves compensation but adds commute strain.',
              'Next six weeks favor written role clarity.',
            ],
            whatTimingSupports: [
              'Comparing two written offers before May 20.',
              'Asking for hybrid terms up front.',
            ],
            options: [
              {
                title: 'Accept with hybrid clause',
                summary: 'Take the new role after confirming remote days in writing.',
                upside: 'Faster scope growth and salary jump.',
                tradeOff: 'Higher relocation logistics.',
                whoItSuits: 'Best if you want a clean team reset.',
              },
              {
                title: 'Stay 90 days and renegotiate',
                summary: 'Use the external offer as benchmark internally.',
                upside: 'Keeps family stability.',
                tradeOff: 'Slower title movement.',
                whoItSuits: 'Best if city move is hard this quarter.',
              },
              {
                title: 'Interview with one more team',
                summary: 'Run one focused 2-week search in your current city.',
                upside: 'Better local benchmark.',
                tradeOff: 'Risks losing the current offer window.',
                whoItSuits: 'Best if you have strong referral leads.',
              },
            ],
            sevenDayPlan: [
              {id: 's1', dayLabel: 'Day 1', text: 'List top 3 non-negotiable role expectations.', done: false},
              {id: 's2', dayLabel: 'Day 2', text: 'Speak with the hiring manager on 6-month deliverables.', done: false},
              {id: 's3', dayLabel: 'Day 3', text: 'Check relocation costs and monthly budget.', done: false},
              {id: 's4', dayLabel: 'Day 4', text: 'Ask current manager about Q3 growth path.', done: false},
              {id: 's5', dayLabel: 'Day 5', text: 'Make a calm written decision before Friday.', done: false},
            ],
            whatToAvoid: ['Deciding under artificial 24-hour urgency.'],
            whenToTalkToGuide: 'Book a 20-minute guide call if both offers tie.',
            checkInQuestion: 'Which role gives you better energy on Monday morning?',
          },
        },
      ],
    });
  });

  app.get('/api/console/calls', (_req, res) => {
    res.json({
      calls: [
        {
          id: 'call-demo-1',
          uid: 'u-demo-1',
          userName: 'Aarav Sharma',
          userPhone: '+919876543210',
          language: 'English',
          status: 'requested',
          createdAt: '2026-04-16T12:00:00.000Z',
          updatedAt: '2026-04-16T12:00:00.000Z',
          windows: [{date: '2026-04-18', slot: 'Evening'}],
          question: 'Should I relocate to Pune for the new engineering lead role?',
          packId: 'pack-demo-1',
          scheduledAt: null,
          meetLink: null,
          guideName: null,
          nextStep: null,
          cancelReason: null,
        },
      ],
    });
  });

  app.get('/api/console/whatsapp', (_req, res) => {
    res.json({
      items: [
        {
          id: 'wa-demo-1',
          recipientName: 'Aarav Sharma',
          recipientPhone: '+919876543210',
          status: 'pending',
          refId: 'pack-demo-1',
          createdAt: '2026-04-16T12:30:00.000Z',
          message: 'Your Divyantar Clarity Pack is ready to review in the app.',
        },
      ],
    });
  });

  app.get('/api/console/data/users', (_req, res) => {
    res.json({
      items: [
        {
          uid: 'u-demo-1',
          sourceDb: 'prod',
          name: 'Aarav Sharma',
          phone: '+919876543210',
          city: 'Bengaluru',
          language: 'en',
          createdAt: '2026-04-10T09:30:00.000Z',
          lastActiveAt: '2026-04-17T08:15:00.000Z',
          asksCount: 4,
          paidOrdersCount: 1,
          acquisitionSource: 'Google organic',
          utmCampaign: 'spring_launch',
          isTestAccount: false,
        },
      ],
      nextCursor: null,
      totalMatched: 1,
    });
  });

  app.post('/api/console/data/privacy/lookup', (_req, res) => {
    res.json({
      phone: '+919876543210',
      found: true,
      primaryUid: 'u-demo-1',
      matchedUids: ['u-demo-1'],
      name: 'Aarav Sharma',
      createdAt: '2026-04-10T09:30:00.000Z',
      authUser: {uid: 'u-demo-1', phoneNumber: '+919876543210'},
      counts: {
        asks: 4,
        reports: 1,
        familyMembers: 1,
        packs: 1,
        credits: 5,
        orders: 1,
        purchases: 1,
        subscriptions: 0,
        refundRequests: 0,
        callRequests: 1,
        dailyData: 7,
      },
    });
  });

  app.get('/api/console/data/questions', (_req, res) => {
    res.json({
      items: [
        {
          id: 'ask-demo-1',
          sourceDb: 'prod',
          uid: 'u-demo-1',
          userName: 'Aarav Sharma',
          userPhone: '+919876543210',
          forProfileName: 'Aarav Sharma',
          question: 'Should I switch my job in May or wait until August?',
          area: 'career',
          language: 'en',
          createdAt: '2026-04-16T10:15:00.000Z',
          userRating: 'accurate',
          latencyMs: 2100,
          costInr: 1.9,
          offTopic: false,
          safetyRedirect: false,
          verdictAgreement: true,
          validationPassed: true,
          rulesMatchedCount: 3,
          answer: 'Your 10th-house period supports steady negotiation in May.',
          answerTrace: {
            matchedRules: [
              {
                id: 'r-10h-sat',
                name: 'Saturn 10th transit review',
                school: 'Vedic',
                evidence: 'Saturn transit in 10th from Moon',
              },
            ],
          },
          consoleFeedback: {answerNote: 'Clean grounded answer', rules: {}},
        },
      ],
      nextCursor: null,
      totalMatched: 1,
    });
  });

  // Mount real backend API router for analytics, insights, testers, clients, learning, rules, safety, dashboard, content
  app.use('/api', createApiRouter());

  // Serve built production dist/ assets + SPA fallback
  app.use(express.static(DIST_DIR));
  app.use((_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });

  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind ephemeral port'));
        return;
      }
      resolve({server, baseUrl: `http://127.0.0.1:${addr.port}`});
    });
    server.on('error', reject);
  });
}

class MinimalCdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    {resolve: (val: any) => void; reject: (err: Error) => void}
  >();
  private eventWaiters = new Map<string, Array<() => void>>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
        const handler = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) {
          handler.reject(new Error(msg.error.message || 'CDP error'));
        } else {
          handler.resolve(msg.result);
        }
      } else if (typeof msg.method === 'string') {
        const list = this.eventWaiters.get(msg.method);
        if (list && list.length > 0) {
          this.eventWaiters.delete(msg.method);
          for (const fn of list) fn();
        }
      }
    });
  }

  static async connect(wsUrl: string): Promise<MinimalCdpClient> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), {once: true});
      ws.addEventListener('error', () => reject(new Error('Failed to connect to CDP')), {
        once: true,
      });
    });
    return new MinimalCdpClient(ws);
  }

  waitForEvent(method: string, timeoutMs = 6000): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(), timeoutMs);
      const list = this.eventWaiters.get(method) ?? [];
      list.push(() => {
        clearTimeout(timer);
        resolve();
      });
      this.eventWaiters.set(method, list);
    });
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {resolve, reject});
      this.ws.send(JSON.stringify({id, method, params}));
    });
  }

  async evalJson<T>(expression: string): Promise<T> {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res?.exceptionDetails) {
      throw new Error(
        `Browser eval failed: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`
      );
    }
    return res?.result?.value as T;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function launchChromeCdp(chromePath: string): Promise<{
  proc: ChildProcess;
  cdp: MinimalCdpClient;
}> {
  const proc = spawn(
    chromePath,
    [
      '--headless',
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=0',
      'about:blank',
    ],
    {stdio: ['ignore', 'pipe', 'pipe']}
  );

  const wsBrowserUrl = await new Promise<string>((resolve, reject) => {
    let stderr = '';
    const timeout = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome CDP endpoint. stderr=${stderr}`));
    }, 10000);
    proc.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timeout);
        resolve(m[1]);
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Chrome exited early (${code}): ${stderr}`));
    });
  });

  const debugPort = new URL(wsBrowserUrl).port;
  const targets = (await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) =>
    r.json()
  )) as Array<{type: string; webSocketDebuggerUrl?: string}>;
  const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!pageTarget?.webSocketDebuggerUrl) {
    proc.kill('SIGKILL');
    throw new Error('Could not find Chrome page target');
  }
  const cdp = await MinimalCdpClient.connect(pageTarget.webSocketDebuggerUrl);
  return {proc, cdp};
}

const AUDIT_DOM_SCRIPT = `(function auditDom(routePathArg, stageArg) {
  var _colorCanvas = document.createElement('canvas');
  _colorCanvas.width = 1;
  _colorCanvas.height = 1;
  var _colorCtx = _colorCanvas.getContext('2d', {willReadFrequently: true});

  function parseColor(str) {
    if (!str) return null;
    var s = String(str).trim().toLowerCase();
    if (s === 'transparent') return [0, 0, 0, 0];
    var m = s.match(/rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)(?:[,\\/\\s]+([\\d.]+))?\\s*\\)/);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    if (_colorCtx) {
      _colorCtx.clearRect(0, 0, 1, 1);
      _colorCtx.fillStyle = s;
      _colorCtx.fillRect(0, 0, 1, 1);
      var px = _colorCtx.getImageData(0, 0, 1, 1).data;
      return [px[0], px[1], px[2], px[3] / 255];
    }
    return null;
  }

  function blendOver(fg, bg) {
    var a = fg[3] + bg[3] * (1 - fg[3]);
    if (a === 0) return [0, 0, 0, 0];
    return [
      (fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / a,
      (fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / a,
      (fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / a,
      a
    ];
  }

  function lum(rgb) {
    function ch(v) {
      var s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2]);
  }

  function ratio(fg, bg) {
    var effFg = fg[3] < 1 ? blendOver(fg, bg) : fg;
    var l1 = lum(effFg);
    var l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function formatRgba(c) {
    return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + Number(c[3].toFixed(2)) + ')';
  }

  function getEffectiveBg(el) {
    var layers = [];
    var cur = el;
    while (cur) {
      var cs = window.getComputedStyle(cur);
      var c = parseColor(cs.backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 0.999) break;
      }
      cur = cur.parentElement;
    }
    var base = [250, 246, 240, 1];
    for (var i = layers.length - 1; i >= 0; i--) {
      base = blendOver(layers[i], base);
    }
    return base;
  }

  function isVisible(el) {
    var rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    var cur = el;
    while (cur) {
      var cs = window.getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) {
        return false;
      }
      cur = cur.parentElement;
    }
    return true;
  }

  function describeEl(el) {
    var tag = el.tagName.toLowerCase();
    var id = el.id ? '#' + el.id : '';
    var testid = el.getAttribute('data-testid');
    var cls = typeof el.className === 'string'
      ? el.className.trim().split(/\\s+/).slice(0, 3).join('.')
      : '';
    return tag + id + (testid ? '[data-testid="' + testid + '"]' : '') + (cls ? '.' + cls : '');
  }

  var found = [];
  var elCount = 0;
  var formCount = 0;
  var allEls = Array.from(document.querySelectorAll('*'));

  for (var idx = 0; idx < allEls.length; idx++) {
    var el = allEls[idx];
    if (!isVisible(el)) continue;
    var tag = el.tagName.toLowerCase();
    if (tag === 'svg' || el.closest('svg')) continue;

    var cs = window.getComputedStyle(el);
    var inputType = tag === 'input' ? (el.type || 'text').toLowerCase() : '';
    var isFormControl =
      tag === 'textarea' ||
      tag === 'select' ||
      el.getAttribute('contenteditable') === 'true' ||
      (tag === 'input' &&
        ['hidden', 'checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color'].indexOf(inputType) === -1);

    if (isFormControl) {
      formCount++;
      var bg = getEffectiveBg(el);
      var fg = parseColor(cs.color);
      var isDisabled = Boolean(el.disabled) || el.hasAttribute('readonly');

      if (fg) {
        var cr = ratio(fg, bg);
        var minReq = isDisabled ? 4.5 : 7.0;
        if (cr < minReq) {
          found.push({
            route: routePathArg,
            stage: stageArg,
            kind: isDisabled ? 'input-disabled' : 'input-value',
            selector: describeEl(el),
            sample: String(el.value || el.getAttribute('placeholder') || tag).slice(0, 48),
            fg: formatRgba(fg),
            bg: formatRgba(bg),
            ratio: Number(cr.toFixed(2)),
            required: minReq
          });
        }
      }

      if (!isDisabled && tag !== 'select') {
        var caret = parseColor(cs.caretColor);
        if (caret) {
          var crCaret = ratio(caret, bg);
          if (crCaret < 7.0) {
            found.push({
              route: routePathArg,
              stage: stageArg,
              kind: 'input-caret',
              selector: describeEl(el),
              sample: String(el.getAttribute('placeholder') || tag).slice(0, 48),
              fg: formatRgba(caret),
              bg: formatRgba(bg),
              ratio: Number(crCaret.toFixed(2)),
              required: 7.0
            });
          }
        }
      }

      var phAttr = el.getAttribute('placeholder');
      if (phAttr && (tag === 'input' || tag === 'textarea')) {
        var phCs = window.getComputedStyle(el, '::placeholder');
        var phColor = parseColor(phCs.color);
        var phOpacity = Number(phCs.opacity || '1');
        if (phColor) {
          var effPh = [phColor[0], phColor[1], phColor[2], phColor[3] * phOpacity];
          var crPh = ratio(effPh, bg);
          if (crPh < 4.5) {
            found.push({
              route: routePathArg,
              stage: stageArg,
              kind: 'input-placeholder',
              selector: describeEl(el),
              sample: phAttr.slice(0, 48),
              fg: formatRgba(effPh),
              bg: formatRgba(bg),
              ratio: Number(crPh.toFixed(2)),
              required: 4.5
            });
          }
        }
      }

      if (tag === 'select') {
        var opt = el.querySelector('option');
        if (opt) {
          var optCs = window.getComputedStyle(opt);
          var optFg = parseColor(optCs.color);
          var optBg = parseColor(optCs.backgroundColor);
          var effOptBg = optBg && optBg[3] > 0 ? blendOver(optBg, bg) : bg;
          if (optFg) {
            var crOpt = ratio(optFg, effOptBg);
            if (crOpt < 4.5) {
              found.push({
                route: routePathArg,
                stage: stageArg,
                kind: 'select-option',
                selector: describeEl(el),
                sample: String(opt.textContent || '').trim().slice(0, 48),
                fg: formatRgba(optFg),
                bg: formatRgba(effOptBg),
                ratio: Number(crOpt.toFixed(2)),
                required: 4.5
              });
            }
          }
        }
      }
      continue;
    }

    if (tag === 'button' && el.disabled) continue;

    var directText = '';
    for (var n = 0; n < el.childNodes.length; n++) {
      if (el.childNodes[n].nodeType === 3) {
        var t = (el.childNodes[n].textContent || '').trim();
        if (t) directText += (directText ? ' ' : '') + t;
      }
    }
    if (!directText) continue;

    elCount++;
    var bg2 = getEffectiveBg(el);
    var fg2 = parseColor(cs.color);
    if (!fg2) continue;

    var effOp = 1;
    var curOp = el;
    while (curOp) {
      effOp *= Number(window.getComputedStyle(curOp).opacity || '1');
      curOp = curOp.parentElement;
    }
    var effFg2 = [fg2[0], fg2[1], fg2[2], fg2[3] * effOp];
    var cr2 = ratio(effFg2, bg2);

    var fontSize = parseFloat(cs.fontSize || '14');
    var fontWeight = parseInt(cs.fontWeight || '400', 10) || 400;
    var isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    var required = isLarge ? 3.0 : 4.5;

    if (cr2 < required) {
      found.push({
        route: routePathArg,
        stage: stageArg,
        kind: 'text',
        selector: describeEl(el),
        sample: directText.slice(0, 60),
        fg: formatRgba(effFg2),
        bg: formatRgba(bg2),
        ratio: Number(cr2.toFixed(2)),
        required: required
      });
    }
  }

  return {found: found, elCount: elCount, formCount: formCount};
})`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const CHROME_BINARY = findChromeBinary();
const hasBrowserRuntime = Boolean(CHROME_BINARY && fs.existsSync(DIST_DIR));

describe.skipIf(!hasBrowserRuntime)('Console Live Browser WCAG AA Contrast Audit', () => {
  it(
    'scans every console page and open form for WCAG AA text & WCAG AAA form control contrast',
    async () => {
      const {server, baseUrl} = await startAuditServer();
      const {proc, cdp} = await launchChromeCdp(CHROME_BINARY!);

      const violations: ContrastViolation[] = [];
      let totalElementsChecked = 0;
      let totalFormControlsChecked = 0;
      const routeStats: Array<{
        route: string;
        stage: string;
        els: number;
        forms: number;
        title: string;
      }> = [];

      try {
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: 1280,
          height: 800,
          deviceScaleFactor: 1,
          mobile: false,
        });

        await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
          source: `try {
            window.localStorage.setItem('divyantar_beta_session_v1', JSON.stringify({
              token: 'beta.contrast-audit-owner-token',
              uid: 'owner-test-uid',
              phone: '+919999999999',
              isAdmin: true,
              isGuide: true,
              createdAt: '2026-04-17T00:00:00.000Z'
            }));
          } catch (e) {}`,
        });

        const auditDom = async (routePath: string, stage: string) => {
          const res = await cdp.evalJson<{
            found: ContrastViolation[];
            elCount: number;
            formCount: number;
            title: string;
          }>(`(() => {
            const out = ${AUDIT_DOM_SCRIPT}(${JSON.stringify(routePath)}, ${JSON.stringify(stage)});
            const h1 = document.querySelector('h1, h2');
            return Object.assign(out, {title: h1 ? (h1.textContent || '').trim().slice(0, 40) : ''});
          })()`);
          totalElementsChecked += res.elCount;
          totalFormControlsChecked += res.formCount;
          routeStats.push({
            route: routePath,
            stage,
            els: res.elCount,
            forms: res.formCount,
            title: res.title,
          });
          violations.push(...res.found);
        };

        const clickButtonByText = async (exactOrSub: string, exact = false): Promise<boolean> => {
          return cdp.evalJson<boolean>(`(() => {
            const buttons = Array.from(document.querySelectorAll('button'));
            const target = buttons.find((b) => {
              const txt = (b.textContent || '').trim();
              return ${exact ? `txt === ${JSON.stringify(exactOrSub)}` : `txt.includes(${JSON.stringify(exactOrSub)})`};
            });
            if (!target) return false;
            target.click();
            return true;
          })()`);
        };

        const waitForConsoleReady = async (expectedPath: string) => {
          const deadline = Date.now() + 5000;
          while (Date.now() < deadline) {
            const ready = await cdp.evalJson<boolean>(`(() => {
              if (window.location.pathname !== ${JSON.stringify(expectedPath)}) return false;
              if (document.querySelector('[data-testid="console-auth-loader"]')) return false;
              const root = document.getElementById('root');
              const txt = root ? (root.textContent || '').trim() : '';
              if (txt.length < 30) return false;
              if (/^Loading/i.test(txt) && txt.length < 80) return false;
              return true;
            })()`);
            if (ready) {
              await sleep(350);
              return;
            }
            await sleep(100);
          }
        };

        const visit = async (routePath: string, extra?: () => Promise<void>) => {
          const loadPromise = cdp.waitForEvent('Page.loadEventFired', 5000);
          await cdp.send('Page.navigate', {url: `${baseUrl}${routePath}`});
          await loadPromise;
          await waitForConsoleReady(routePath);
          await auditDom(routePath, 'initial');
          if (extra) {
            await extra();
          }
        };

        // 1. /console — Owner Analytics Dashboard + Custom date inputs
        await visit('/console', async () => {
          if (await clickButtonByText('Custom', true)) {
            await sleep(150);
            await auditDom('/console', 'custom-date-inputs');
          }
        });

        // 2. /console/users — Dark Data Console Users + Erase User Data modal + preview confirmation
        await visit('/console/users', async () => {
          if (await clickButtonByText('Erase user data')) {
            await sleep(150);
            await auditDom('/console/users', 'erase-modal-open');
            await cdp.evalJson(`(() => {
              const inp = document.querySelector('[data-testid="erase-phone-input"]');
              if (inp) {
                const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                setter.call(inp, '+919876543210');
                inp.dispatchEvent(new Event('input', {bubbles: true}));
              }
            })()`);
            await sleep(50);
            await cdp.evalJson(`(() => {
              const btn = document.querySelector('[data-testid="erase-lookup-btn"]');
              if (btn) btn.click();
            })()`);
            await sleep(250);
            await auditDom('/console/users', 'erase-modal-confirm-inputs');
          }
        });

        // 3. /console/data — Dark Data Console Questions + QuestionDetailModal
        await visit('/console/data', async () => {
          if (await clickButtonByText('Questions')) {
            await sleep(250);
            await auditDom('/console/data', 'questions-tab');
            await cdp.evalJson(`(() => {
              const row = Array.from(document.querySelectorAll('tr, button, div')).find(
                (el) => (el.textContent || '').includes('Should I switch my job')
              );
              if (row) row.click();
            })()`);
            await sleep(200);
            await auditDom('/console/data', 'question-detail-modal');
          }
        });

        // 4. /console/review — Clarity Pack Review Queue (25+ editable textareas/inputs + Send back box)
        await visit('/console/review', async () => {
          if (await clickButtonByText('Send back')) {
            await sleep(150);
            await auditDom('/console/review', 'send-back-form');
          }
        });

        // 5. /console/calls — Calls Queue (Schedule form + Cancel this call request danger box)
        await visit('/console/calls', async () => {
          if (await clickButtonByText('Schedule call')) {
            await sleep(150);
            await auditDom('/console/calls', 'schedule-form');
          }
          if (await clickButtonByText('Cancel', true)) {
            await sleep(150);
            await cdp.evalJson(`(() => {
              const inp = document.querySelector('input[placeholder*="Optional reason"]');
              if (inp) {
                const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                setter.call(inp, 'User requested reschedule to Friday evening');
                inp.dispatchEvent(new Event('input', {bubbles: true}));
              }
            })()`);
            await sleep(50);
            await auditDom('/console/calls', 'cancel-call-request-form');
          }
        });

        // 6. Remaining console & admin routes
        await visit('/console/whatsapp');
        await visit('/console/insights');
        await visit('/console/testers');
        await visit('/console/clients');
        await visit('/console/learning');
        await visit('/console/rules', async () => {
          if (await clickButtonByText('All rules')) {
            await sleep(200);
            await auditDom('/console/rules', 'all-rules-tab');
            if (await clickButtonByText('Edit')) {
              await sleep(200);
              await auditDom('/console/rules', 'rule-editor-modal');
            }
          }
        });
        await visit('/console/safety');
        await visit('/console/dashboard');
        await visit('/admin/content', async () => {
          if (await clickButtonByText('Edit', true)) {
            await sleep(200);
            await auditDom('/admin/content', 'content-editor-modal');
          }
        });
        await visit('/admin/chart', async () => {
          await cdp.evalJson(`(() => {
            const sel = document.querySelector('select');
            if (sel) {
              const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
              setter.call(sel, 'unknown');
              sel.dispatchEvent(new Event('change', {bubbles: true}));
            }
          })()`);
          await sleep(150);
          await auditDom('/admin/chart', 'disabled-birth-time-input');
        });

        const statsSummary = routeStats
          .map((s) => `${s.route}[${s.stage}]: ${s.els}els/${s.forms}forms ("${s.title}")`)
          .join(' | ');

        // Ensure NO console page crashed into ErrorBoundary
        const crashed = routeStats.filter((s) => s.title.toLowerCase().includes('something went wrong'));
        expect(crashed, statsSummary).toEqual([]);
        expect(totalElementsChecked, statsSummary).toBeGreaterThan(500);
        expect(totalFormControlsChecked, statsSummary).toBeGreaterThan(80);

        if (violations.length > 0) {
          const report = violations
            .slice(0, 40)
            .map(
              (v) =>
                `[${v.route} :: ${v.stage}] (${v.kind}) ${v.selector} "${v.sample}" — fg=${v.fg} bg=${v.bg} ratio=${v.ratio} < ${v.required}`
            )
            .join('\n');
          throw new Error(
            `Found ${violations.length} WCAG contrast violation(s) across console pages (${totalElementsChecked} text elements, ${totalFormControlsChecked} form controls scanned):\n${report}`
          );
        }
      } finally {
        cdp.close();
        proc.kill('SIGKILL');
        server.close();
      }
    },
    60000
  );
});
