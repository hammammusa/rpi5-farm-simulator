import { expect, test, type Page } from '@playwright/test';

// The "Arduino IDE" tab: a simple Arduino workbench (canvas, parts panel, 3D view, Start
// Simulation) with a "Code" panel that is a simulated Arduino IDE 2.x driving the simulated Uno.
async function openLab(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__rpi5sim?.useApp.getState().runtimeState === 'ready', null, { timeout: 120_000 });
  await page.getByTestId('tab-arduino').click();
  await expect(page.getByTestId('arduino-lab')).toBeVisible();
  // the workbench opens its own Arduino project (the default project holds a Raspberry Pi)
  await expect.poll(() => page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.components.map((c: any) => c.type).join(','))).toBe('arduino_uno,breadboard');
  return errors;
}

async function openIde(page: Page) {
  const errors = await openLab(page);
  await page.getByTestId('lab-code').click();
  await expect(page.getByTestId('arduino-ide')).toBeVisible();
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
  await expect(page.getByTestId('lab-sim')).toContainText('Stop Simulation', { timeout: 180_000 });
  await expect(page.getByTestId('ide-notice').filter({ hasText: 'Done uploading.' })).toBeVisible();
  const lit: boolean[] = [];
  for (let i = 0; i < 14; i++) {
    lit.push(await page.evaluate((id) => !!(window as any).__rpi5sim.sim.vis.get(id)?.l, id));
    await page.waitForTimeout(250);
  }
  expect(lit.some((x) => x)).toBe(true);
  expect(lit.some((x) => !x)).toBe(true);

  await page.getByTestId('lab-view-3d').click();
  await expect(page.getByTestId('bench-3d')).toBeVisible();
  // press the red RESET push-button on the 3D board: the sketch restarts (board keeps running)
  const cap = (await page.locator('[data-reset] > div > div').last().boundingBox())!;
  await page.mouse.click(cap.x + cap.width / 2, cap.y + cap.height / 2);
  await expect(page.getByTestId('lab-sim')).toContainText('Stop Simulation');
  await page.getByTestId('lab-sim').click();
  await expect(page.getByTestId('lab-sim')).toContainText('Start Simulation');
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
  await expect.poll(() => page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.components.some((c: any) => c.type === 'potentiometer'))).toBe(true);
  await page.getByTestId('lab-view-3d').click();
  await page.getByTestId('ide-upload').click();
  await expect(page.getByTestId('lab-sim')).toContainText('Stop Simulation', { timeout: 180_000 });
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
  const box = (await page.getByTestId('bench-3d').boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + box.height - 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + box.height - 100, { steps: 8 });
  await page.mouse.up();
  expect(await stage.getAttribute('style')).not.toBe(before);
});

test('workbench: parts with real pictures, DHT22 in the circuit and in 3D, Start Simulation, Arabic keeps the IDE left-to-right', async ({ page }) => {
  const errors = await openLab(page);
  // simple canvas: no minimap, no pin squares until hover; every component in the parts panel
  await expect(page.getByTestId('minimap')).toHaveCount(0);
  const total = await page.locator('.lab-tile').count();
  expect(total).toBeGreaterThan(110);
  for (const ty of ['arduino_uno', 'dht22', 'bme280', 'mq135', 'l298n', 'oled_ssd1306', 'ws2812_strip', 'relay_module', 'hc595']) await expect(page.getByTestId(`lab-part-${ty}`)).toHaveCount(1);
  await expect(page.getByTestId('lab-part-rpi5')).toHaveCount(0);
  await page.getByTestId('lab-search').fill('dht');
  await expect(page.getByTestId('lab-part-dht22')).toBeVisible();
  await expect(page.getByTestId('lab-part-led')).toHaveCount(0);
  await page.getByTestId('lab-part-dht22').click();
  await page.getByTestId('lab-search').fill('');
  // drag an LED from the panel onto the canvas
  await page.getByTestId('lab-part-led').dragTo(page.getByTestId('workspace'), { targetPosition: { x: 300, y: 200 } });
  const types = await page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.components.map((c: any) => c.type));
  expect(types).toEqual(expect.arrayContaining(['arduino_uno', 'breadboard', 'dht22', 'led']));
  const dht = await page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.components.find((c: any) => c.type === 'dht22').id);

  // the properties card of the selected DHT22 sets its temperature and humidity
  await page.evaluate((id) => (window as any).__rpi5sim.useApp.getState().select([id]), dht);
  await expect(page.getByTestId('lab-card')).toContainText('DHT22');
  await page.getByTestId('lab-prop-temperature').locator('input[type=number]').fill('31.5');
  await page.getByTestId('lab-prop-humidity').locator('input[type=number]').fill('72');
  const props = await page.evaluate((id) => (window as any).__rpi5sim.useApp.getState().doc.components.find((c: any) => c.id === id).props, dht);
  expect(props.temperature).toBe(31.5);
  expect(props.humidity).toBe(72);

  // 3D: the DHT22 stands on the desk next to the Uno
  await page.getByTestId('lab-view-3d').click();
  await expect(page.locator(`[data-part="${dht}"]`)).toBeVisible();
  await expect(page.locator(`[data-part="${dht}"].upright`)).toHaveCount(1);
  // clicking a part in 3D selects it and opens its card
  await page.evaluate(() => (window as any).__rpi5sim.useApp.getState().select([]));
  await expect(page.getByTestId('lab-card')).toHaveCount(0);
  const face = (await page.locator(`[data-part="${dht}"] svg`).first().boundingBox())!;
  await page.mouse.click(face.x + face.width / 2, face.y + face.height / 2);
  await expect(page.getByTestId('lab-card')).toContainText('DHT22');
  await page.getByTestId('lab-view-circuit').click();

  // Start Simulation builds the sketch and runs it on the Uno
  await page.getByTestId('lab-sim').click();
  await expect(page.getByTestId('lab-sim')).toContainText('Stop Simulation', { timeout: 180_000 });
  await page.getByTestId('lab-sim').click();
  await expect(page.getByTestId('lab-sim')).toContainText('Start Simulation');

  // Arabic UI: the workbench is translated but the IDE and the code stay left-to-right
  await page.evaluate(() => (window as any).__rpi5sim.useApp.getState().setLang('ar'));
  await page.getByTestId('lab-code').click();
  await expect(page.getByTestId('lab-sim')).toContainText('بدء المحاكاة');
  await expect(page.getByTestId('arduino-ide')).toHaveAttribute('dir', 'ltr');
  expect(await page.locator('.ino-editor .cm-content').evaluate((e) => getComputedStyle(e).direction)).toBe('ltr');
  await page.evaluate(() => (window as any).__rpi5sim.useApp.getState().setLang('en'));
  expect(errors).toEqual([]);
});

test('the workbench keeps its own Arduino projects and gives the other tabs their project back', async ({ page }) => {
  const errors = await openLab(page);
  const first = await page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.id);
  await page.getByTestId('lab-part-buzzer').click();
  // leave: the Circuit tab gets the Raspberry Pi project back
  await page.getByTestId('tab-circuit').click();
  await expect.poll(() => page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.components.some((c: any) => c.type === 'rpi5'))).toBe(true);
  // come back: the same Arduino project, with the buzzer
  await page.getByTestId('tab-arduino').click();
  await expect.poll(() => page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.id)).toBe(first);
  expect(await page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.components.some((c: any) => c.type === 'buzzer'))).toBe(true);
  // a second project from the Projects menu, then switch back to the first one
  await page.getByTestId('lab-projects-btn').click();
  await page.getByTestId('lab-new').click();
  await expect.poll(() => page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.id)).not.toBe(first);
  await page.getByTestId('lab-projects-btn').click();
  await page.getByTestId(`lab-project-${first}`).click();
  await expect.poll(() => page.evaluate(() => (window as any).__rpi5sim.useApp.getState().doc.id)).toBe(first);
  expect(errors).toEqual([]);
});
