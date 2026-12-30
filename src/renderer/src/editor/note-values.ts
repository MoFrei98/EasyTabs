/** Namen der Notenwerte und ihre Zeichen aus der Notenschrift Bravura (SMuFL). */
export const NOTE_VALUES: Record<number, { name: string; glyph: string }> = {
    1: { name: 'Ganze', glyph: '\uE1D2' },
    2: { name: 'Halbe', glyph: '\uE1D3' },
    4: { name: 'Viertel', glyph: '\uE1D5' },
    8: { name: 'Achtel', glyph: '\uE1D7' },
    16: { name: '16tel', glyph: '\uE1D9' },
    32: { name: '32tel', glyph: '\uE1DB' },
    64: { name: '64tel', glyph: '\uE1DD' },
    128: { name: '128tel', glyph: '\uE1DF' },
    256: { name: '256tel', glyph: '\uE1E1' }
};
