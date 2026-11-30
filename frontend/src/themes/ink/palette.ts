import scene from './scene.json' with {type:'json'}

export const inkPalettes={dark:scene.dark,light:scene.light}
export type InkPalette=typeof inkPalettes.light
