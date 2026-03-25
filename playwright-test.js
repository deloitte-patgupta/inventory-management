const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const screenshotDir = path.join(__dirname, 'playwright-screenshots');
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

  const results = [];

  for (const route of routes) {
    const url = `http://localhost:3000${route.path}`;
    const consoleMessages = [];
    const consoleErrors = [];

    page.on('console', (msg) => {
      const text = `[${msg.type()}] ${msg.text()}`;
      consoleMessages.push(text);
      if (msg.type() === 'error') {
        consoleErrors.push(text);
      }
    });

    page.on('pageerror', (err) => {
      consoleErrors.push(`[pageerror] ${err.message}`);
    });

    try {
      const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 15000 });
      await page.waitForTimeout(2000); // Allow data to load

      const title = await page.title();
      const bodyText = await page.evaluate(() => {
        // Get meaningful visible text
        const h1 = document.querySelector('h1');
        const h2 = document.querySelector('h2');
        const mainContent = document.querySelector('main') || document.body;
        return {
          h1: h1 ? h1.innerText : null,
          h2: h2 ? h2.innerText : null,
          bodySnippet: mainContent.innerText.substring(0, 500)
        };
      });

      const screenshotPath = path.join(screenshotDir, `${route.name.toLowerCase()}.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true });

      results.push({
        name: route.name,
        url,
        status: response ? response.status() : 'unknown',
        title,
        h1: bodyText.h1,
        h2: bodyText.h2,
        bodySnippet: bodyText.bodySnippet,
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

    // Remove event listeners to avoid duplicates
    page.removeAllListeners('console');
    page.removeAllListeners('pageerror');
  }

  // Also test nav links by clicking them
  console.log('\n=== NAV LINK TEST ===');
  await page.goto('http://localhost:3000', { waitUntil: 'networkidle', timeout: 15000 });
  await page.waitForTimeout(1000);

  const navLinks = await page.evaluate(() => {
    const links = Array.from(document.querySelectorAll('a, nav a, .nav a, [class*="nav"] a, [class*="sidebar"] a'));
    return links.map(l => ({ text: l.innerText.trim(), href: l.getAttribute('href') }));
  });

  console.log('Nav links found:', JSON.stringify(navLinks, null, 2));

  // Final report
  console.log('\n=== TEST RESULTS ===\n');
  for (const r of results) {
    console.log(`--- ${r.name} (${r.url}) ---`);
    if (!r.loaded) {
      console.log(`  FAILED TO LOAD: ${r.error}`);
    } else {
      console.log(`  HTTP Status: ${r.status}`);
      console.log(`  Page Title: ${r.title}`);
      console.log(`  H1: ${r.h1 || '(none)'}`);
      console.log(`  H2: ${r.h2 || '(none)'}`);
      console.log(`  Body snippet:\n${r.bodySnippet}`);
      console.log(`  Console errors: ${r.consoleErrors.length}`);
      if (r.consoleErrors.length > 0) {
        r.consoleErrors.forEach(e => console.log(`    ERROR: ${e}`));
      }
      if (r.allConsoleMessages.length > 0) {
        console.log(`  All console messages (${r.allConsoleMessages.length}):`);
        r.allConsoleMessages.slice(0, 10).forEach(m => console.log(`    ${m}`));
      }
      console.log(`  Screenshot: ${r.screenshot}`);
    }
    console.log('');
  }

  await browser.close();
})();
