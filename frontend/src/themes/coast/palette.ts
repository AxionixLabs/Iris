import coast from './scene.json' with {type:'json'}

export const coastalPalettes={dark:coast.dark,light:coast.light}
export type CoastalPalette=typeof coastalPalettes.light | typeof coastalPalettes.dark
