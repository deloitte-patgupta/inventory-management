const { chromium } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const SCREENSHOTS_DIR = path.join(__dirname, 'screenshots');
if (!fs.existsSync(SCREENSHOTS_DIR)) {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
}

const ROUTES = [
  { name: 'Dashboard', path: '/' },
  { name: 'Inventory', path: '/inventory' },
  { name: 'Orders', path: '/orders' },
  { name: 'Demand', path: '/demand' },
  { name: 'Spending', path: '/spending' },
  { name: 'Reports', path: '/reports' },
  { name: 'Restocking', path: '/restocking' },
];

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  const results = [];

  // Collect console errors
  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  // Collect page errors
  const pageErrors = [];
  page.on('pageerror', err => {
    pageErrors.push(err.message);
  });

  for (const route of ROUTES) {
    const url = `http://localhost:3000${route.path}`;
    console.log(`\nTesting: ${route.name} (${url})`);

    consoleErrors.length = 0;
    pageErrors.length = 0;

    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
      // Wait for Vue to render
      await sleep(2000);

      const screenshotPath = path.join(SCREENSHOTS_DIR, `${route.name.toLowerCase()}.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true });

      // Get page title and check for error messages
      const title = await page.title();
      const bodyText = await page.evaluate(() => document.body.innerText);
      const hasLoadingError = bodyText.toLowerCase().includes('failed to load') ||
                              bodyText.toLowerCase().includes('error loading') ||
                              bodyText.toLowerCase().includes('network error');

      // Count visible data rows/cards
      const cardCount = await page.evaluate(() => {
        const cards = document.querySelectorAll('.card, .summary-card, .metric-card, tr, .item-row');
        return cards.length;
      });

      // Get nav links visible
      const navLinks = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('nav a, .nav-link, .sidebar a'));
        return links.map(l => l.textContent.trim()).filter(t => t.length > 0);
      });

      results.push({
        name: route.name,
        url,
        status: 'OK',
        httpStatus: response ? response.status() : 'N/A',
        screenshotPath,
        consoleErrors: [...consoleErrors],
        pageErrors: [...pageErrors],
        hasLoadingError,
        cardCount,
        navLinks: navLinks.slice(0, 10),
        snippetOfContent: bodyText.substring(0, 300).replace(/\n+/g, ' ').trim()
      });

      console.log(`  Status: ${response ? response.status() : 'N/A'}`);
      console.log(`  Console errors: ${consoleErrors.length}`);
      console.log(`  Page errors: ${pageErrors.length}`);
      console.log(`  Has loading error: ${hasLoadingError}`);
      console.log(`  Card/row count: ${cardCount}`);
      console.log(`  Screenshot: ${screenshotPath}`);

    } catch (err) {
      console.log(`  FAILED: ${err.message}`);
      results.push({
        name: route.name,
        url,
        status: 'FAILED',
        error: err.message,
        consoleErrors: [...consoleErrors],
        pageErrors: [...pageErrors],
      });
    }
  }

  await browser.close();

  // Write summary JSON
  const summaryPath = path.join(SCREENSHOTS_DIR, 'summary.json');
  fs.writeFileSync(summaryPath, JSON.stringify(results, null, 2));
  console.log(`\n\nSummary written to: ${summaryPath}`);

  // Print final summary
  console.log('\n===== TEST SUMMARY =====');
  for (const r of results) {
    const errCount = (r.consoleErrors || []).length + (r.pageErrors || []).length;
    const status = r.status === 'FAILED' ? 'FAILED' :
                   (r.hasLoadingError || errCount > 0) ? 'WARNINGS' : 'PASS';
    console.log(`${status.padEnd(8)} | ${r.name.padEnd(12)} | errors: ${errCount} | cards/rows: ${r.cardCount || 0}`);
  }
})();
