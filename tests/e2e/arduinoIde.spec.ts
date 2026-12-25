import { expect, test, type Page } from '@playwright/test';

// The "Arduino IDE" tab: a simulated Arduino IDE 2.x driving a simulated Arduino Uno.
async function openIde(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__rpi5sim?.useApp.getState().runtimeState === 'ready', null, { timeout: 120_000 });
  await page.getByTestId('tab-arduino').click();
  await expect(page.getByTestId('arduino-ide')).toBeVisible();
  await page.getByTestId('connect-uno').first().click();
  await expect(page.getByTestId('ide-status')).toContainText(/Arduino Uno on COM\d+/);
  return errors;
}

const unoId = (page: Page) => page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.components.find((c: any) => c.type === 'arduino_uno').id as string);

async function setSketch(page: Page, code: string) {
  await page.evaluate((code) => {
    const { useApp } = (window as any).__rpi5sim;
    const st = useApp.getState();
    const id = st.doc.components.find((c: any) => c.type === 'arduino_uno').id;
    st.setDoc({ ...st.doc, files: st.doc.files.map((f: any) => (f.name === `${id}/${id}.ino` ? { ...f, content: code } : f)) }, { history: false });
  }, code);
}

async function openExample(page: Page, folder: string, name: string) {
  await page.getByTestId('ide-menu-file').click();
  await page.getByTestId('menu-examples').hover();
  await page.getByTestId('menu-examples').getByText(folder, { exact: true }).hover();
  await page.getByTestId(`ex-${name}`).click();
}

test('new sketch, Blink example, Verify size report, Upload, L LED blinks, RESET', async ({ page }) => {
  const errors = await openIde(page);
  const id = await unoId(page);
  await expect(page.getByTestId('ide-tabs')).toContainText(`${id}.ino`);
  await expect(page.locator('.ino-editor')).toContainText('put your setup code here, to run once:');
  await expect(page.getByTestId('ide-debug')).toBeDisabled();

  await openExample(page, '01.Basics', 'Blink');
  await expect(page.locator('.ino-editor')).toContainText('digitalWrite(LED_BUILTIN, HIGH);');
  await page.getByTestId('ide-verify').click();
  await expect(page.getByTestId('ide-output')).toContainText(/Sketch uses \d+ bytes \(\d+%\) of program storage space\. Maximum is 32256 bytes\./, { timeout: 180_000 });
  await expect(page.getByTestId('ide-output')).toContainText('Maximum is 2048 bytes.');
  await expect(page.getByTestId('ide-notice').filter({ hasText: 'Done compiling.' })).toBeVisible();

  await page.getByTestId('ide-upload').click();
  await expect(page.getByTestId('ide-hardware')).toContainText('Running', { timeout: 180_000 });
  await expect(page.getByTestId('ide-notice').filter({ hasText: 'Done uploading.' })).toBeVisible();
  const lit: boolean[] = [];
  for (let i = 0; i < 14; i++) {
    lit.push(await page.evaluate((id) => !!(window as any).__rpi5sim.sim.vis.get(id)?.l, id));
    await page.waitForTimeout(250);
  }
  expect(lit.some((x) => x)).toBe(true);
  expect(lit.some((x) => !x)).toBe(true);

  await expect(page.getByTestId('uno-3d')).toBeVisible();
  // press the red RESET push-button on the 3D board: the sketch restarts (board keeps running)
  const cap = (await page.locator('[data-reset] > div > div').last().boundingBox())!;
  await page.mouse.click(cap.x + cap.width / 2, cap.y + cap.height / 2);
  await expect(page.getByTestId('ide-hardware')).toContainText('Running');
  expect(errors).toEqual([]);
});

test('compile errors look like avr-gcc and mark the line; missing library is a fatal error', async ({ page }) => {
  await openIde(page);
  await setSketch(page, 'void setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrit(13, HIGH);\n}\n');
  await page.getByTestId('ide-verify').click();
  const out = page.getByTestId('ide-output');
  await expect(out).toContainText("error: 'digitalWrit' was not declared in this scope", { timeout: 180_000 });
  await expect(out).toContainText("In function 'void loop()':");
  await expect(out).toContainText('exit status 1');
  await expect(out).toContainText("Compilation error: 'digitalWrit' was not declared in this scope");
  await expect(page.locator('.ino-error-line')).toHaveCount(1);

  await setSketch(page, '#include <DHT.h>\nvoid setup() {}\nvoid loop() {}\n');
  await page.getByTestId('ide-verify').click();
  await expect(out).toContainText('fatal error: DHT.h: No such file or directory', { timeout: 180_000 });
  await expect(out).toContainText('compilation terminated.');
});

test('Library Manager: install with dependencies, then the library builds and its examples appear', async ({ page }) => {
  await openIde(page);
  await page.getByTestId('act-libraries').click();
  await expect(page.getByTestId('library-manager')).toBeVisible();
  await page.getByTestId('lib-search').fill('DHT');
  await page.getByTestId('install-DHT sensor library').click();
  await expect(page.getByTestId('dlg-deps')).toContainText('Adafruit Unified Sensor');
  await page.getByTestId('install-all').click();
  await expect(page.getByTestId('ide-output')).toContainText('Installed DHT sensor library@1.4.6', { timeout: 30_000 });
  await expect(page.getByTestId('ide-output')).toContainText('Installed Adafruit Unified Sensor@1.1.14');
  await expect(page.getByTestId('remove-DHT sensor library')).toBeVisible();

  await openExample(page, 'DHT sensor library', 'DHTtester');
  await page.getByTestId('ide-verify').click();
  await expect(page.getByTestId('ide-output')).toContainText('Sketch uses', { timeout: 180_000 });
});

test('Serial Monitor and Plotter show what the sketch prints; the 3D board can be rotated', async ({ page }) => {
  await openIde(page);
  await openExample(page, '01.Basics', 'AnalogReadSerial');
  await page.getByRole('button', { name: 'ADD THE EXAMPLE CIRCUIT' }).click();
  await page.getByTestId('hw-board').click();
  await page.getByTestId('ide-upload').click();
  await expect(page.getByTestId('ide-hardware')).toContainText('Running', { timeout: 180_000 });
  await page.getByTestId('tab-monitor').click();
  await expect(page.getByTestId('monitor-out')).toContainText(/5[01]\d/, { timeout: 20_000 });
  await expect(page.getByTestId('monitor-input')).toHaveAttribute('placeholder', /Message \(Enter to send message to 'Arduino Uno' on 'COM\d+'\)/);

  // wrong baud rate in the monitor: garbage, like a real board
  await page.getByTestId('monitor-clear').click();
  await page.getByTestId('monitor-baud').selectOption('115200');
  await page.waitForTimeout(1500);
  expect(await page.getByTestId('monitor-out').textContent()).not.toMatch(/^(\d+\n)+$/);
  await page.getByTestId('monitor-baud').selectOption('9600');

  await page.getByTestId('ide-plotter-btn').click();
  await expect(page.getByTestId('serial-plotter')).toBeVisible();

  const stage = page.locator('.uno3d-stage');
  const before = await stage.getAttribute('style');
  const box = (await page.getByTestId('uno-3d').boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + box.height - 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + box.height - 100, { steps: 8 });
  await page.mouse.up();
  expect(await stage.getAttribute('style')).not.toBe(before);
});
