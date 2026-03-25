const { chromium } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const screenshotDir = path.join(__dirname, 'screenshots');
if (!fs.existsSync(screenshotDir)) {
  fs.mkdirSync(screenshotDir, { recursive: true });
}

const routes = [
  { name: 'Dashboard', path: '/' },
  { name: 'Inventory', path: '/inventory' },
  { name: 'Orders', path: '/orders' },
  { name: 'Demand', path: '/demand' },
  { name: 'Spending', path: '/spending' },
  { name: 'Reports', path: '/reports' },
  { name: 'Restocking', path: '/restocking' },
];

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  // First: grab nav links from landing page
  const allConsoleOnLanding = [];
  page.on('console', (msg) => {
    allConsoleOnLanding.push(`[${msg.type()}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    allConsoleOnLanding.push(`[pageerror] ${err.message}`);
  });

  await page.goto('http://localhost:3000', { waitUntil: 'networkidle', timeout: 20000 });
  await page.waitForTimeout(2000);

  const navLinks = await page.evaluate(() => {
    const links = Array.from(document.querySelectorAll('a'));
    return links.map(l => ({
      text: l.innerText.trim().replace(/\n/g, ' '),
      href: l.getAttribute('href'),
      classes: l.className
    }));
  });

  page.removeAllListeners('console');
  page.removeAllListeners('pageerror');

  console.log('=== NAV LINKS FOUND ON LANDING PAGE ===');
  navLinks.forEach(l => console.log(`  "${l.text}" -> ${l.href}  [classes: ${l.classes}]`));
  console.log('');

  const results = [];

  for (const route of routes) {
    const url = `http://localhost:3000${route.path}`;
    const consoleMessages = [];
    const consoleErrors = [];

    const consoleHandler = (msg) => {
      const text = `[${msg.type()}] ${msg.text()}`;
      consoleMessages.push(text);
      if (msg.type() === 'error') {
        consoleErrors.push(text);
      }
    };
    const pageErrorHandler = (err) => {
      const text = `[pageerror] ${err.message}`;
      consoleMessages.push(text);
      consoleErrors.push(text);
    };

    page.on('console', consoleHandler);
    page.on('pageerror', pageErrorHandler);

    try {
      const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 20000 });
      await page.waitForTimeout(3000); // Allow data to load

      const pageInfo = await page.evaluate(() => {
        const getVisible = (selector) => {
          const el = document.querySelector(selector);
          return el ? el.innerText.trim() : null;
        };
        const headings = Array.from(document.querySelectorAll('h1, h2, h3')).map(h => ({
          tag: h.tagName,
          text: h.innerText.trim()
        }));
        const cards = Array.from(document.querySelectorAll('[class*="card"], [class*="metric"], [class*="stat"]')).length;
        const tables = document.querySelectorAll('table').length;
        const svgs = document.querySelectorAll('svg').length;
        const loadingEls = Array.from(document.querySelectorAll('*')).filter(el =>
          el.childNodes.length === 1 &&
          el.childNodes[0].nodeType === 3 &&
          el.childNodes[0].textContent.trim().toLowerCase().includes('loading')
        ).length;
        const errorEls = Array.from(document.querySelectorAll('[class*="error"]')).map(el => el.innerText.trim()).filter(t => t);
        const bodyText = document.body.innerText.substring(0, 800);
        return { headings, cards, tables, svgs, loadingEls, errorEls, bodyText };
      });

      const screenshotPath = path.join(screenshotDir, `${route.name.toLowerCase()}.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true });

      results.push({
        name: route.name,
        url,
        httpStatus: response ? response.status() : 'unknown',
        headings: pageInfo.headings,
        cardCount: pageInfo.cards,
        tableCount: pageInfo.tables,
        svgCount: pageInfo.svgs,
        loadingIndicators: pageInfo.loadingEls,
        errorElements: pageInfo.errorEls,
        bodyText: pageInfo.bodyText,
        consoleErrors,
        allConsoleMessages: consoleMessages,
        screenshot: screenshotPath,
        loaded: true
      });
    } catch (err) {
      results.push({
        name: route.name,
        url,
        error: err.message,
        consoleErrors,
        loaded: false
      });
    }

    page.off('console', consoleHandler);
    page.off('pageerror', pageErrorHandler);
  }

  console.log('=== PAGE TEST RESULTS ===\n');
  for (const r of results) {
    console.log(`--- ${r.name} (${r.url}) ---`);
    if (!r.loaded) {
      console.log(`  STATUS: FAILED TO LOAD`);
      console.log(`  Error: ${r.error}`);
    } else {
      console.log(`  HTTP Status: ${r.httpStatus}`);
      console.log(`  Headings: ${JSON.stringify(r.headings)}`);
      console.log(`  Cards/metric elements: ${r.cardCount}`);
      console.log(`  Tables: ${r.tableCount}`);
      console.log(`  SVG charts: ${r.svgCount}`);
      console.log(`  Loading indicators: ${r.loadingIndicators}`);
      if (r.errorElements.length > 0) {
        console.log(`  Error elements on page: ${JSON.stringify(r.errorElements)}`);
      }
      console.log(`  Console errors (${r.consoleErrors.length}):`);
      r.consoleErrors.forEach(e => console.log(`    ${e}`));
      if (r.allConsoleMessages.length > 0) {
        console.log(`  All console messages (${r.allConsoleMessages.length}):`);
        r.allConsoleMessages.forEach(m => console.log(`    ${m}`));
      }
      console.log(`  Body text snippet:\n${r.bodyText.split('\n').map(l => '    ' + l).join('\n')}`);
      console.log(`  Screenshot saved: ${r.screenshot}`);
    }
    console.log('');
  }

  // Summary
  console.log('=== SUMMARY ===');
  const loaded = results.filter(r => r.loaded);
  const failed = results.filter(r => !r.loaded);
  const withErrors = results.filter(r => r.loaded && r.consoleErrors.length > 0);
  console.log(`Pages that loaded: ${loaded.length}/${results.length}`);
  console.log(`Pages that failed to load: ${failed.length}`);
  console.log(`Pages with console errors: ${withErrors.length}`);
  withErrors.forEach(r => console.log(`  - ${r.name}: ${r.consoleErrors.length} error(s)`));

  await browser.close();
})();
