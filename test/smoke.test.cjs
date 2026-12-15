const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repositoryRoot = path.resolve(__dirname, '..');

function repositoryPath(relativePath) {
  return path.join(repositoryRoot, ...relativePath.split('/'));
}

function readRepositoryFile(relativePath) {
  return fs.readFileSync(repositoryPath(relativePath), 'utf8');
}

function getAttribute(tag, attributeName) {
  const escapedName = attributeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = tag.match(new RegExp(`\\b${escapedName}\\s*=\\s*(["'])(.*?)\\1`, 'i'));
  return match ? match[2] : undefined;
}

function tagsNamed(html, tagName) {
  return html.match(new RegExp(`<${tagName}\\b[^>]*>`, 'gi')) || [];
}

function hasClass(tag, className) {
  const classes = (getAttribute(tag, 'class') || '').split(/\s+/);
  return classes.includes(className);
}

function hasHref(html, expectedHref) {
  return tagsNamed(html, 'a').some((tag) => getAttribute(tag, 'href') === expectedHref);
}

test('required public files exist', () => {
  const requiredFiles = [
    'index.html',
    'privacy/index.html',
    'terms/index.html',
    'sitemap.xml',
    'script.js',
    'style.css',
  ];

  for (const relativePath of requiredFiles) {
    assert.equal(
      fs.existsSync(repositoryPath(relativePath)),
      true,
      `Missing required public file: ${relativePath}`,
    );
  }
});

test('main page retains required structural invariants', () => {
  const html = readRepositoryFile('index.html');
  const mainContent = tagsNamed(html, 'main').find(
    (tag) => getAttribute(tag, 'id') === 'main-content',
  );
  const mobileNavToggle = tagsNamed(html, 'button').find((tag) =>
    hasClass(tag, 'mobile-nav-toggle'),
  );

  assert.ok(mainContent, 'Expected a main element with id="main-content"');
  assert.ok(mobileNavToggle, 'Expected an element with class="mobile-nav-toggle"');
  assert.equal(getAttribute(mobileNavToggle, 'aria-expanded'), 'false');
  assert.ok(tagsNamed(html, 'section').some((tag) => getAttribute(tag, 'id') === 'report'), 'Expected public report status section');
});

test('public report status does not collect email or submit forms', () => {
  for (const relativePath of ['index.html', 'experiment/index.html', 'privacy/index.html', 'terms/index.html', '404.html']) {
    const html = readRepositoryFile(relativePath);
    assert.equal(tagsNamed(html, 'form').length, 0, relativePath);
    assert.equal(tagsNamed(html, 'input').some((tag) => getAttribute(tag, 'type') === 'email' || getAttribute(tag, 'name') === 'email'), false, relativePath);
    assert.doesNotMatch(html, /https?:\/\/formspree\.io\/f\//i);
  }
  const html = readRepositoryFile('index.html');
  assert.match(html, /If the report is published, it will be available on this website without registration/);
  assert.equal(hasHref(html, '/privacy/'), true);
});

test('security metadata and external blank-target links retain protections', () => {
  const htmlFiles = ['index.html', 'privacy/index.html', 'terms/index.html', 'experiment/index.html', '404.html'];

  for (const relativePath of htmlFiles) {
    const html = readRepositoryFile(relativePath);
    const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
    assert.ok(head, relativePath + ': missing document head');
    const metas = tagsNamed(html, 'meta');
    const policies = metas.filter((tag) => (getAttribute(tag, 'http-equiv') || '').toLowerCase() === 'content-security-policy');
    const referrers = metas.filter((tag) => (getAttribute(tag, 'name') || '').toLowerCase() === 'referrer');
    assert.equal(policies.length, 1, relativePath + ': expected exactly one CSP');
    assert.equal(referrers.length, 1, relativePath + ': expected exactly one referrer policy');
    assert.equal(getAttribute(referrers[0], 'content'), 'no-referrer', relativePath);
    assert.ok(head[1].includes(policies[0]), relativePath + ': CSP must be in head');
    assert.ok(head[1].includes(referrers[0]), relativePath + ': referrer must be in head');
    const firstResource = head[1].search(/<(?:link|script|style|base)\b/i);
    assert.ok(firstResource >= 0, relativePath + ': expected resource metadata');
    assert.ok(head[1].indexOf(policies[0]) < firstResource, relativePath + ': CSP must precede resources');
    assert.ok(head[1].indexOf(referrers[0]) < firstResource, relativePath + ': referrer must precede resources');

    const expectedDirectives = [
      "default-src 'self'",
      relativePath === '404.html' ? "script-src 'none'" : "script-src 'self'",
      "style-src 'self'",
      "img-src 'self'",
      "font-src 'self'",
      "connect-src 'none'",
      "form-action 'none'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-src 'none'",
      "worker-src 'none'",
      "manifest-src 'none'",
    ];
    const actualDirectives = (getAttribute(policies[0], 'content') || '')
      .split(';').map((directive) => directive.trim().replace(/\s+/g, ' ')).filter(Boolean);
    assert.deepEqual(actualDirectives.sort(), expectedDirectives.sort(), relativePath + ': CSP directive mismatch');

    const externalBlankLinks = tagsNamed(html, 'a').filter((tag) => {
      const href = getAttribute(tag, 'href') || '';
      return getAttribute(tag, 'target') === '_blank' && /^https?:\/\//i.test(href);
    });

    for (const link of externalBlankLinks) {
      const relTokens = (getAttribute(link, 'rel') || '').toLowerCase().split(/\s+/);
      assert.ok(relTokens.includes('noopener'), `${relativePath}: target="_blank" link lacks noopener`);
      assert.ok(relTokens.includes('noreferrer'), `${relativePath}: target="_blank" link lacks noreferrer`);
    }
  }
});

test('main page retains legal and experiment navigation', () => {
  const html = readRepositoryFile('index.html');

  assert.equal(hasHref(html, '/privacy/'), true, 'Expected a link to /privacy/');
  assert.equal(hasHref(html, '/terms/'), true, 'Expected a link to /terms/');
  assert.equal(hasHref(html, '/experiment'), true, 'Expected a link to /experiment');
});

test('sitemap retains all required public URLs', () => {
  const sitemap = readRepositoryFile('sitemap.xml');
  const requiredUrls = [
    'https://humnlabs.io/',
    'https://humnlabs.io/experiment/',
    'https://humnlabs.io/privacy/',
    'https://humnlabs.io/terms/',
  ];

  for (const url of requiredUrls) {
    assert.ok(sitemap.includes(`<loc>${url}</loc>`), `Sitemap is missing ${url}`);
  }
});

test('public copy retains operator and product-truth invariants', () => {
  const mainHtml = readRepositoryFile('index.html');
  const experimentHtml = readRepositoryFile('experiment/index.html');
  const experimentJs = readRepositoryFile('experiment/experiment.js');
  const privacyHtml = readRepositoryFile('privacy/index.html');
  const termsHtml = readRepositoryFile('terms/index.html');

  assert.equal(mainHtml.includes('confidence-based verification'), false);
  assert.equal(experimentHtml.includes('HUMN Labs Inc.'), false);
  assert.ok(
    experimentHtml.includes('© 2026 HUMNLABS — operated by Smyrna Digitale. All rights reserved.'),
  );

  for (const legalHtml of [privacyHtml, termsHtml]) {
    assert.ok(legalHtml.includes('Smyrna Bouw'));
    assert.ok(legalHtml.includes('72332050'));
    assert.ok(legalHtml.includes('NL002480877B28'));
    assert.equal(legalHtml.includes('LEGAL DOKÜMANTASYON'), false);
  }

  assert.ok(privacyHtml.includes('a trade name of <strong>Smyrna Bouw</strong>'));
  assert.equal(termsHtml.includes('exclusive property of HUMNLABS'), false);

  assert.equal(experimentHtml.includes('Nothing is sent to any server.'), false);
  assert.equal(experimentHtml.includes('No cookies, storage, or logs are created or saved.'), false);
  assert.ok(
    experimentHtml.includes(
      'Experiment signal samples are not transmitted to HUMNLABS servers or persistently stored by the experiment.',
    ),
  );
  assert.ok(
    experimentHtml.includes(
      'Standard web hosting request logs may still be processed as described in our Privacy Policy.',
    ),
  );

  assert.ok(experimentHtml.includes('The reaction signal will be marked as Excluded'));
  assert.ok(experimentJs.includes("reactionStatus = 'Excluded';"));
});

test('report and experiment-data wording avoids retired or unsupported claims', () => {
  const publicPages = [
    'index.html',
    'privacy/index.html',
    'terms/index.html',
    'experiment/index.html',
  ];
  const retiredPhrases = [
    'Human Presence &amp; Trust Report 2026',
    'Human Presence & Trust Report 2026',
    'volatile browser RAM',
    '100% session-only retention',
    'Discarded immediately',
    'registered for early access',
    'volatile client-side memory',
    'immediately discards',
    'Access the Report',
    'Report Updates',
    'notify you when the report is released',
  ];

  for (const relativePath of publicPages) {
    const html = readRepositoryFile(relativePath);
    for (const phrase of retiredPhrases) {
      assert.equal(html.includes(phrase), false, `${relativePath} still contains "${phrase}"`);
    }
  }

  for (const relativePath of ['privacy/index.html', 'terms/index.html']) {
    assert.equal(
      readRepositoryFile(relativePath).includes('confidence in human presence'),
      false,
      `${relativePath} still contains "confidence in human presence"`,
    );
  }
});

test('shared script has no registration submission or external transport code', () => {
  const script = readRepositoryFile('script.js');
  assert.doesNotMatch(script, /formspree|waitlistForm|FormData|\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/i);
  const css = readRepositoryFile('style.css');
  assert.doesNotMatch(css, /\.waitlist-form|\.email-input|\.btn-submit|\.form-feedback/);
  const privacy = readRepositoryFile('privacy/index.html');
  assert.match(privacy, /Discontinuing the integration does not itself erase previously submitted data/);
  assert.match(privacy, /without undue delay/);
});

test('public pages keep unique ids and resolvable homepage fragment links', () => {
  const publicPages = [
    'index.html',
    'privacy/index.html',
    'terms/index.html',
    'experiment/index.html',
    '404.html',
  ];
  const idsFor = (html) => [...html.matchAll(/\sid\s*=\s*"([^"]+)"/g)].map((match) => match[1]);
  const homepageIds = new Set(idsFor(readRepositoryFile('index.html')));
  const legacyAnchors = [
    'insight',
    'challenge',
    'problem',
    'research-areas',
    'current-research',
    'methodology',
    'engine-status',
    'boundaries',
    'dashboard',
    'waitlist', // Legacy fragment only, no registration form.
    'report',
  ];

  for (const anchor of legacyAnchors) {
    assert.ok(homepageIds.has(anchor), `Homepage is missing legacy anchor #${anchor}`);
  }

  for (const relativePath of publicPages) {
    const html = readRepositoryFile(relativePath);
    const ids = idsFor(html);
    const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
    assert.deepEqual(duplicates, [], `${relativePath} has duplicate ids`);

    const pageIds = new Set(ids);
    for (const tag of tagsNamed(html, 'a')) {
      const href = getAttribute(tag, 'href') || '';
      if (href.startsWith('/#')) {
        assert.ok(homepageIds.has(href.slice(2)), `${relativePath}: broken link ${href}`);
      } else if (href.startsWith('#')) {
        assert.ok(pageIds.has(href.slice(1)), `${relativePath}: broken link ${href}`);
      }
    }
  }
});

