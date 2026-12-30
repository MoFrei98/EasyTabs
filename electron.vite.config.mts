import { alphaTab } from '@coderline/alphatab-vite';
import { defineConfig } from 'electron-vite';

export default defineConfig({
    main: {},
    preload: {},
    renderer: {
        // Kopiert Notenschrift und SoundFont und bindet die Worker von alphaTab richtig ein.
        plugins: [alphaTab()]
    }
});
