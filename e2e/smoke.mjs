// Startet die gebaute App, schreibt Triolen über die Tastatur, speichert und öffnet die Datei wieder.
// Mit einem Pfad als Argument wird stattdessen das fertig gepackte Programm geprüft.
import { _electron } from 'playwright-core';
import electronPath from 'electron';
import { strToU8, zipSync } from 'fflate';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const output = resolve('e2e/output');
await mkdir(output, { recursive: true });
const folder = await mkdtemp(join(tmpdir(), 'easytabs-e2e-'));
const target = join(folder, 'riff.gp');

/** Wartet, bis nach dem Zeichnen auch der Cursor seine endgültige Lage hat. */
async function settledBox(locator) {
    let box = await locator.boundingBox();
    for (let same = 0; same < 4; ) {
        await new Promise(done => setTimeout(done, 100));
        const next = await locator.boundingBox();
        same = JSON.stringify(next) === JSON.stringify(box) ? same + 1 : 0;
        box = next;
    }
    return box;
}

const packaged = process.argv[2];
const app = await _electron.launch({
    executablePath: packaged ? resolve(packaged) : electronPath,
    args: [...(packaged ? [] : ['.']), `--user-data-dir=${join(folder, 'profil')}`]
});
const problems = [];
try {
    const page = await app.firstWindow();
    page.on('console', message => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', error => problems.push(String(error)));
    // Die App muss offline laufen: Alles, was sie lädt, muss aus ihr selbst kommen.
    const requests = [];
    page.on('request', request => requests.push(request.url()));
    await page.context().setOffline(true);
    await page.reload();
    await page.waitForSelector('#score svg', { timeout: 20_000 });
    await page.waitForSelector('#cursor:not([hidden])');

    // Dialoge des Betriebssystems beantworten.
    await app.evaluate(({ dialog }, path) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, target);

    const text = selector => page.locator(selector).innerText();
    const fretsShown = () =>
        page.locator('#score svg text').allTextContents().then(all => all.filter(t => /^\d+$/.test(t)));

    const playing = on =>
        page.waitForFunction(
            state => document.getElementById('play').getAttribute('aria-pressed') === state, String(on), { timeout: 10_000 }
        );

    await page.keyboard.press('t');
    for (const fret of ['5', '7', '8']) {
        await page.keyboard.press(fret);
    }
    await page.keyboard.press('t');
    await page.keyboard.type('12');
    await page.waitForTimeout(800);
    await page.keyboard.type('15');
    await page.waitForTimeout(800);
    await page.keyboard.type('12');
    await page.waitForTimeout(500);
    assert.match(await text('#position'), /Takt 1 von 4 · Schlag 7/);
    await page.screenshot({ path: join(output, '1-triolen.png') });

    await page.locator('#notation').uncheck();
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(output, '2-nur-tabulatur.png') });
    await page.locator('#notation').check();

    await page.locator('#title').fill('Triolen-Riff');
    await page.keyboard.press('Enter');
    // Der Titel muss sofort im Blatt stehen, nicht erst nach dem nächsten Öffnen.
    await page.waitForFunction(() =>
        [...document.querySelectorAll('#score svg text')].some(text => text.textContent === 'Triolen-Riff')
    );
    await page.locator('[data-command="save"]').click();
    await page.waitForFunction(() => document.getElementById('message').textContent.startsWith('Gespeichert'));
    assert.ok((await stat(target)).size > 1000);
    const before = await fretsShown();

    await page.locator('[data-command="open"]').click();
    await page.waitForFunction(() => document.getElementById('message').textContent === '');
    await page.waitForTimeout(700);
    assert.equal(await page.locator('#title').inputValue(), 'Triolen-Riff');
    assert.deepEqual(await fretsShown(), before);
    assert.equal(before.filter(t => t === '12').length, 2, `Bünde im Bild: ${before}`);

    await page.waitForSelector('#play:not([disabled])', { timeout: 20_000 });
    assert.equal(await page.locator('#score .at-cursors').isVisible(), false);
    await page.keyboard.press(' ');
    await playing(true);
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(output, '3-wiedergabe.png') });
    await page.keyboard.press(' ');
    await playing(false);

    // Nach einer Änderung muss die Wiedergabe den neuen Stand laden und trotzdem starten.
    const menu = label =>
        app.evaluate(({ Menu }, wanted) => {
            const items = Menu.getApplicationMenu().items.flatMap(item => item.submenu?.items ?? []);
            items.find(item => item.label === wanted).click();
        }, label);
    await menu('Takt davor einfügen');
    await page.waitForFunction(() => document.getElementById('position').textContent.includes('von 5'));
    await page.keyboard.press(' ');
    await playing(true);
    await page.keyboard.press(' ');
    await playing(false);
    await menu('Rückgängig');
    await page.waitForFunction(() => document.getElementById('position').textContent.includes('von 4'));

    // Ein Klick auf die dritte Saite im zweiten Takt setzt den Cursor genau dorthin.
    await page.keyboard.press('Control+ArrowRight');
    const box = await settledBox(page.locator('#cursor'));
    await page.keyboard.press('Control+ArrowLeft');
    await page.mouse.click(box.x + box.width / 2, box.y + (box.height * 2.7) / 6.4);
    assert.match(await text('#position'), /Takt 2 von 4 · Schlag 1 · Saite 3/);

    // Vier Achtel schreiben, die ersten drei mit der Maus markieren und unter Takt → Unterteilung triolisch machen.
    for (const fret of ['2', '4', '5', '9']) {
        await page.keyboard.press(fret);
        await page.keyboard.press('Enter');
    }
    await page.keyboard.press('Control+ArrowLeft');
    await page.keyboard.press('Control+ArrowRight');
    const from = await settledBox(page.locator('#cursor'));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const to = await settledBox(page.locator('#cursor'));
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    assert.equal(await text('#position'), 'Markiert: 3 Noten · Takt 2');
    assert.equal(await page.locator('#selection div').count(), 1);
    assert.equal(await text('#subdivision-now'), 'Straight 1/8');
    await page.locator('#subdivision summary').click();
    await page.locator('[data-command="triplets-8"]').click();
    await page.waitForFunction(() => document.getElementById('subdivision-now').textContent === 'Triolen 1/8');
    await settledBox(page.locator('#cursor'));
    assert.equal(await text('#position'), 'Markiert: 3 Noten · Takt 2');
    await page.screenshot({ path: join(output, '4-markiert.png') });
    await page.keyboard.press(' ');
    await playing(true);
    await page.waitForFunction(() => document.getElementById('display-bar').textContent.startsWith('2/'));
    await page.keyboard.press(' ');
    await playing(false);

    // Die vierte Note löschen: Entf macht eine Pause daraus, der Knopf entfernt auch die.
    const count = async fret => (await fretsShown()).filter(shown => shown === fret).length;
    assert.equal(await count('9'), 1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => document.getElementById('message').textContent.includes('Nochmal Entf'));
    await settledBox(page.locator('#cursor'));
    assert.equal(await count('9'), 0);
    await page.locator('#durations button', { hasText: 'Löschen' }).click();
    await page.waitForFunction(() => document.getElementById('message').textContent === '');
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => document.getElementById('message').textContent.includes('nichts, was man löschen'));
    await page.keyboard.press('Control+ArrowLeft');
    await page.keyboard.press('Control+ArrowRight');

    // Spurdaten im Inspektor ändern, Leisten ein- und ausblenden.
    await page.locator('#tab-track').click();
    await page.locator('#track-name').fill('Rhythmus');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.track-row .track-name[aria-current]').textContent === '1. Rhythmus');
    await page.locator('#track-tuning').selectOption('drop-d');
    await page.waitForFunction(() => document.querySelectorAll('#track-strings select')[5].value === '38');
    await page.locator('.track-row .mute').click();
    assert.equal(await page.locator('.track-row .mute').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'viewport');
    await page.locator('#tab-song').click();
    for (const panel of ['palette', 'tracks', 'inspector']) {
        await page.locator(`[data-command="toggle-${panel}"]`).click();
        assert.equal(await page.locator(`#${panel}`).isVisible(), false);
        await page.locator(`[data-command="toggle-${panel}"]`).click();
        assert.equal(await page.locator(`#${panel}`).isVisible(), true);
    }

    // Eine TuxGuitar-Datei mit einer Triole öffnen. Speichern muss dafür eine neue .gp-Datei vorschlagen.
    const beats = [3, 6, 9].map((fret, i) =>
        `<TGBeat><preciseStart>${2882880 + i * 960960}</preciseStart><voice empty="false"><duration value="8">` +
        `<divisionType enters="3" times="2"/></duration><note string="2" value="${fret}"/></voice></TGBeat>`);
    const bars = 90;
    const lastStart = 2882880 + (bars - 1) * 4 * 2882880;
    const lastBeat = `<TGBeat><preciseStart>${lastStart}</preciseStart><voice empty="false"><duration value="4"/>` +
        '<note string="3" value="17"/></voice></TGBeat>';
    const tuxGuitar = join(folder, 'tux.tg');
    await writeFile(tuxGuitar, zipSync({ 'content.xml': strToU8(
        '<TuxGuitarFile><TGSong><name>Aus TuxGuitar</name><TGMeasureHeader><tempo>90</tempo></TGMeasureHeader>' +
        '<TGMeasureHeader/>'.repeat(bars - 1) + '<TGTrack><name>G</name>' +
        [64, 59, 55, 50, 45, 40].map(string => `<TGString>${string}</TGString>`).join('') +
        `<TGMeasure>${beats.join('')}</TGMeasure>${'<TGMeasure/>'.repeat(bars - 2)}<TGMeasure>${lastBeat}</TGMeasure>` +
        '</TGTrack></TGSong></TuxGuitarFile>') }));
    await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
        dialog.showMessageBox = async () => ({ response: 1 });
        dialog.showSaveDialog = async (_window, options) => {
            globalThis.suggestedName = options.defaultPath;
            return { canceled: true, filePath: '' };
        };
    }, tuxGuitar);
    await page.locator('[data-command="open"]').click();
    await page.waitForFunction(() => document.getElementById('title').value === 'Aus TuxGuitar');
    await settledBox(page.locator('#cursor'));
    assert.deepEqual((await fretsShown()).filter(fret => fret !== '1').slice(0, 3), ['3', '6', '9']);

    // Zwei Seiten nebeneinander: Der letzte Takt liegt rechts, dort müssen Klick und Cursor genau treffen.
    await page.locator('#two-pages').click();
    await page.waitForFunction(() => document.querySelectorAll('.page').length % 2 === 0);
    await page.keyboard.press('End');
    const last = await settledBox(page.locator('#cursor'));
    const pages = await page.locator('.page').evaluateAll(all => all.map(p => p.getBoundingClientRect().toJSON()));
    const onPage = pages.findIndex(p => last.x > p.left && last.x < p.right && last.y > p.top && last.y < p.bottom);
    assert.ok(onPage >= 0, `Cursor neben den Seiten: ${JSON.stringify(last)}`);
    assert.equal(pages[0].top, pages[1].top);
    await page.screenshot({ path: join(output, '5-zwei-seiten.png') });
    await page.keyboard.press('Home');
    await settledBox(page.locator('#cursor'));
    assert.equal(await page.locator('#viewport').evaluate(viewport => viewport.scrollTop), 0);
    const firstRight = await page.evaluate(() => {
        const { left } = document.querySelectorAll('.page')[1].getBoundingClientRect();
        const line = [...document.querySelectorAll('.at-surface > div')].find(d => d.getBoundingClientRect().left >= left - 1);
        const { x, y, width, height } = line.getBoundingClientRect();
        return { x: x + width / 2, y: y + height * 0.75 };
    });
    await page.mouse.click(firstRight.x, firstRight.y);
    const clicked = await settledBox(page.locator('#cursor'));
    assert.ok(Math.abs(clicked.x + clicked.width / 2 - firstRight.x) < 60, `Klick rechts: ${JSON.stringify({ firstRight, clicked })}`);
    assert.doesNotMatch(await text('#position'), /^Takt 1 von/);
    await page.locator('#two-pages').click();
    await page.locator('[data-command="save"]').click();
    await page.waitForTimeout(300);
    assert.equal(await app.evaluate(() => globalThis.suggestedName), 'tux.gp');

    assert.deepEqual(problems, []);
    assert.ok(requests.some(url => url.endsWith('default.sf3')), 'Die Klänge wurden nicht geladen.');
    assert.deepEqual(requests.filter(url => !/^(app:\/\/easytabs\/|blob:|data:)/.test(url)), []);
    console.log('E2E in Ordnung. Bilder:', output);
} catch (error) {
    console.error('Meldungen aus der App:', problems);
    await (await app.firstWindow()).screenshot({ path: join(output, 'fehler.png') }).catch(() => {});
    throw error;
} finally {
    await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {});
    await app.close().catch(() => {});
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
