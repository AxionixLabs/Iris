import coast from './theme.json' with {type:'json'}

export const coastalPalettes=coast.scenePalettes
export type CoastalPalette=typeof coastalPalettes.light | typeof coastalPalettes.dark
