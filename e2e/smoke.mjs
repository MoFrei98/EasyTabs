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
    args: [
        ...(packaged ? [] : ['.']),
        `--user-data-dir=${join(folder, 'profil')}`,
        // Ohne Ton, und auch hinter anderen Fenstern wird weitergezeichnet. Sonst hängen die Klicks.
        '--mute-audio',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding'
    ]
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

    // Jeder Knopf der Werkzeugleiste muss auf seiner ganzen Fläche treffen, auch neben den hohen Notenzeichen.
    const missed = await page.locator('#palette button').evaluateAll(buttons =>
        buttons.flatMap(button => {
            const { left, right, top, bottom } = button.getBoundingClientRect();
            const points = [];
            for (let x = left + 2; x < right - 1; x += 4) {
                for (let y = top + 2; y < bottom - 1; y += 4) {
                    points.push(document.elementFromPoint(x, y)?.closest('button'));
                }
            }
            return points.every(hit => hit === button) ? [] : [button.title];
        })
    );
    assert.deepEqual(missed, []);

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
    // Zwei Achteltriolen füllen die Hälfte: Das steht unten in Worten und als Notenzeichen direkt am Takt.
    assert.equal(await text('#bar-check'), 'Takt 1: fehlt noch Halbe');
    const checks = () => page.locator('#bar-checks div').evaluateAll(all => all.map(d => `${d.dataset.bar} ${d.textContent}`));
    assert.deepEqual(await checks(), ['1 fehlt\uE1D3']);
    await page.screenshot({ path: join(output, '1-triolen.png') });

    // Ohne Notenzeile wandern Hälse und Triolenklammern an die Tabulatur, sonst sieht man keine Notenwerte.
    await page.locator('#notation').uncheck();
    await page.waitForTimeout(700);
    assert.equal(await page.locator('#score svg text').allTextContents().then(all => all.filter(t => /^\uE883$/.test(t)).length), 2);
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

    // Vier Achtel schreiben, die ersten drei mit der Maus markieren und beim Notenwert auf Triolisch schalten.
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
    const isPressed = selector => page.locator(selector).getAttribute('aria-pressed');
    assert.deepEqual([await isPressed('#straight'), await isPressed('#triplets')], ['true', 'false']);
    await page.locator('#triplets').click();
    await page.waitForSelector('#triplets[aria-pressed="true"]');
    assert.equal(await isPressed('#straight'), 'false');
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

    // Zuletzt geöffnet: beide Dateien stehen auf dem Zettel und im Menü, ohne Dialog kommt man zurück.
    const recentNames = () => page.locator('#recent-list .recent-name').allTextContents();
    await page.locator('#recent-button').click();
    await page.waitForSelector('#recent-list button:focus');
    assert.deepEqual(await recentNames(), ['tux.tg', 'riff.gp']);
    await page.screenshot({ path: join(output, '6-zuletzt.png') });
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#recent').isVisible(), false);
    const recentMenu = action =>
        app.evaluate(({ Menu }, wanted) => {
            const items = Menu.getApplicationMenu().items[0].submenu.items.find(({ label }) => label === 'Zuletzt geöffnet');
            const { items: entries } = items.submenu;
            if (wanted) {
                entries.find(({ label }) => label.startsWith(wanted)).click();
            }
            return entries.map(({ label }) => label);
        }, action);
    assert.match((await recentMenu())[0], /^tux\.tg {2}– {2}/);
    await recentMenu('Als Liste zeigen');
    await page.waitForSelector('#recent-list button:focus');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.getElementById('title').value === 'Triolen-Riff');
    assert.equal(await page.locator('#recent').isVisible(), false);
    assert.match((await recentMenu())[0], /^riff\.gp/);
    // Eine gelöschte Datei verschwindet mit einer verständlichen Meldung.
    await rm(tuxGuitar);
    await recentMenu('tux.tg');
    await page.waitForFunction(() => document.getElementById('message').textContent.includes('verschoben oder gelöscht'));
    assert.match(await text('#message'), /^tux\.tg lässt sich nicht öffnen: Die Datei/);
    assert.equal(await page.locator('#title').inputValue(), 'Triolen-Riff');
    await page.locator('#recent-button').click();
    await page.waitForSelector('#recent-list button:focus');
    assert.deepEqual(await recentNames(), ['riff.gp']);
    await page.locator('#recent-clear').click();
    await page.waitForFunction(() => !document.getElementById('recent').matches(':popover-open'));
    assert.equal((await recentMenu())[0], 'Noch keine Dateien');

    // Neuer Tab: Enter im Titelfeld legt an, Abbrechen lässt alles, wie es war.
    await page.locator('[data-command="new"]').click();
    await page.locator('#new-dialog [name="title"]').fill('Verworfen');
    await page.locator('#new-cancel').click();
    assert.equal(await page.locator('#title').inputValue(), 'Triolen-Riff');
    await page.locator('[data-command="new"]').click();
    await page.locator('#new-dialog [name="title"]').fill('Neues Lied');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.getElementById('title').value === 'Neues Lied');
    assert.equal(await text('#message'), 'Neuer Tab angelegt.');
    assert.match(await text('#position'), /^Takt 1 von 4/);

    // Kopieren und einfügen, bis der Takt voll ist, dann ausschneiden.
    for (const fret of ['5', '7']) {
        await page.keyboard.press(fret);
        await page.keyboard.press('Enter');
    }
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Control+c');
    await page.waitForFunction(() => document.getElementById('message').textContent.startsWith('2 Noten kopiert'));
    for (let i = 0; i < 2; i++) {
        await page.keyboard.press('Control+v');
    }
    await menu('Einfügen');
    await page.waitForFunction(() => document.getElementById('position').textContent.startsWith('Takt 2 von 4'));
    await settledBox(page.locator('#cursor'));
    const riff = async () => (await fretsShown()).filter(fret => fret === '5' || fret === '7').join(' ');
    assert.equal(await riff(), '5 7 5 7 5 7 5 7');
    // Der Takt ist gerade voll geworden: Das Häkchen kommt einmal und geht von selbst wieder.
    assert.deepEqual(await checks(), ['1 ✓']);
    await page.screenshot({ path: join(output, '7-eingefuegt.png') });
    await page.keyboard.press('Control+ArrowLeft');
    assert.deepEqual(await checks(), ['1 ✓']);
    assert.equal(await text('#bar-check'), '');
    await page.waitForFunction(() => !document.querySelector('#bar-checks div'), undefined, { timeout: 5000 });
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await checks(), []);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Control+Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Control+x');
    await page.waitForFunction(() => document.getElementById('message').textContent.startsWith('8 Noten ausgeschnitten'));
    await settledBox(page.locator('#cursor'));
    assert.equal(await riff(), '');
    assert.equal(await text('#bar-check'), '');
    assert.deepEqual(await checks(), []);

    // Im Textfeld gehören die Tasten und das Menü dem Text. Abgefangen, damit die echte Zwischenablage egal ist.
    await page.evaluate(() => {
        window.clipboardEvents = [];
        for (const type of ['copy', 'cut', 'paste']) {
            document.addEventListener(type, event => {
                window.clipboardEvents.push(`${type} ${event.target.id}`);
                event.preventDefault();
            }, true);
        }
    });
    await page.locator('#title').focus();
    await page.keyboard.press('Control+v');
    await app.evaluate(({ BrowserWindow, Menu }) => {
        const items = Menu.getApplicationMenu().items.flatMap(item => item.submenu?.items ?? []);
        items.find(({ label }) => label === 'Einfügen').click(undefined, BrowserWindow.getAllWindows()[0]);
    });
    await page.waitForFunction(() => window.clipboardEvents.length >= 2);
    assert.deepEqual(await page.evaluate(() => window.clipboardEvents), ['paste title', 'paste title']);
    assert.equal(await riff(), '');
    await page.locator('#viewport').focus();
    await page.keyboard.press('Control+c');
    assert.equal(await page.evaluate(() => window.clipboardEvents.length), 2);

    // Jeder getippte Bund klingt sofort, auf einer stummen Spur nicht. Gemessen wird kurz vor dem Lautsprecher.
    await page.addInitScript(() => {
        const { connect } = AudioNode.prototype;
        AudioNode.prototype.connect = function (target, ...rest) {
            if (target instanceof AudioDestinationNode) {
                window.meter = this.context.createAnalyser();
                window.lastNode = this.constructor.name;
                connect.call(this, window.meter);
            }
            return connect.call(this, target, ...rest);
        };
    });
    await page.reload();
    await page.waitForSelector('#play:not([disabled])', { timeout: 20_000 });
    // Vor dem Lautsprecher sitzt der Limiter, sonst übersteuern dichte Akkorde.
    assert.equal(await page.evaluate(() => window.lastNode), 'GainNode');
    const loudestAfter = async key => {
        await page.keyboard.press(key);
        return page.evaluate(async () => {
            const samples = new Float32Array(2048);
            let peak = 0;
            for (const end = performance.now() + 700; performance.now() < end; ) {
                window.meter?.getFloatTimeDomainData(samples);
                peak = Math.max(peak, ...samples.map(Math.abs));
                await new Promise(done => setTimeout(done, 20));
            }
            return peak;
        });
    };
    assert.ok((await loudestAfter('5')) > 0.02, 'Der getippte Bund ist nicht zu hören');
    // Eine Viertel dauert bei 120 bpm eine halbe Sekunde, danach darf sie nur noch ausklingen.
    await page.waitForTimeout(1500);
    await page.locator('#durations button[title^="Viertel"]').click();
    const lateLevel = await page.evaluate(async () => {
        const samples = new Float32Array(2048);
        const levels = [];
        for (const start = performance.now(); performance.now() - start < 1500; ) {
            window.meter.getFloatTimeDomainData(samples);
            levels.push([performance.now() - start, Math.max(...samples.map(Math.abs))]);
            await new Promise(done => setTimeout(done, 20));
        }
        const loudest = from => Math.max(...levels.filter(([time]) => time >= from).map(([, level]) => level));
        return loudest(1250) / loudest(0);
    });
    assert.ok(lateLevel < 0.02, `Die Viertel klingt zu lange nach: ${lateLevel}`);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1500);
    assert.ok((await loudestAfter('ArrowRight')) < 0.01, 'Eine Cursorbewegung ist zu hören');
    await page.locator('#tracks button[aria-label*="tumm"]').first().click();
    assert.ok((await loudestAfter('7')) < 0.01, 'Eine stumme Spur ist zu hören');

    // Die Meldung oben ist gewollt und steht deshalb auch in der Konsole.
    problems.splice(0, problems.length, ...problems.filter(text => !text.includes('verschoben oder gelöscht')));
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
