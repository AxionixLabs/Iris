import type {ThemeTone} from '../types'

export type CatBreed='siamese'|'ginger'
export const SIAMESE_SEASONS=['spring','summer','autumn','winter'] as const
export type SiameseSeason=typeof SIAMESE_SEASONS[number]

type SeasonColors={wash:string;light:string;shadow:string;detail:string;highlight:string}
export const siameseSeasonPalettes:Record<ThemeTone,Record<SiameseSeason,SeasonColors>>={
  dark:{
    spring:{wash:'180, 137, 175',light:'224, 183, 208',shadow:'#332840',detail:'#dba1b7',highlight:'#f4c9d1'},
    summer:{wash:'99, 156, 145',light:'168, 203, 180',shadow:'#142b30',detail:'#7eaf9a',highlight:'#f2e6a8'},
    autumn:{wash:'183, 128, 106',light:'240, 194, 145',shadow:'#442c31',detail:'#bd815f',highlight:'#f1bc81'},
    winter:{wash:'120, 154, 202',light:'194, 220, 245',shadow:'#243b61',detail:'#a6c6e6',highlight:'#e8f1ff'},
  },
  light:{
    spring:{wash:'223, 175, 202',light:'239, 209, 220',shadow:'#917285',detail:'#c984a3',highlight:'#ecb4c8'},
    summer:{wash:'161, 196, 162',light:'196, 213, 162',shadow:'#677e6b',detail:'#769d7c',highlight:'#a5bc7b'},
    autumn:{wash:'232, 184, 137',light:'245, 209, 160',shadow:'#a77c65',detail:'#be7858',highlight:'#e0a06c'},
    winter:{wash:'165, 197, 231',light:'201, 224, 246',shadow:'#7d95b3',detail:'#9bb9d9',highlight:'#849fc1'},
  },
}

export interface CatCoatPalette{
  outline:string
  body:string
  shade:string
  shadeSoft:string
  eye:string
  blush:string
  blushSoft:string
  mouthFill:string
  tongue:string
  tabbyStripe?:string
}

export interface SiameseCanvasPalette{
  outline:string
  body:string
  shade:string
  shadeSoft:string
  eye:string
  blush:string
  blushSoft:string
  mouthFill:string
  tongue:string
  heartFill:string
  heartStroke:string
  sparkle:string
  shadow:string
  bowlFill:string
  bowlRim:string
  bowlShade:string
  bowlHoverOutline:string
  bowlHoverTint:string
  kibble:string
  kibbleDark:string
  bagFill:string
  bagAccent:string
  birdBody:string
  birdWing:string
  birdBeak:string
  birdBlush:string
  paper:string
  paperGlow:string
  rippleRing:string
  rippleInner:string
  rippleGlow:string
  butterflyWing:string
  butterflyAccent:string
  yarnFill:string
  yarnShade:string
  leafFill:string
  leafVein:string
  laserCore:string
  laserGlow:string
  boxFill:string
  boxShade:string
  boxFlap:string
  fishFill:string
  fishShade:string
  bubbleFill:string
  bubbleShine:string
  fireflyCore:string
  fireflyGlow:string
  sunbeamInner:string
  sunbeamOuter:string
  moonColor:string
  sunCore:string
  sunHalo:string
  cloudFill:string
  cloudStroke:string
  carrierShell:string
  carrierShade:string
  carrierInterior:string
  carrierCushion:string
  carrierDome:string
  carrierRim:string
  carrierLatch:string
  treatTubeFill:string
  treatTubeStripe:string
  treatPuree:string
  catnipFill:string
  catnipVein:string
  wandStick:string
  wandFeather:string
  bellGold:string
  bellCollar:string
  bellCollarHighlight:string
  bellOutline:string
  bellShade:string
  bellHighlight:string
}

export const siamesePalettes:Record<ThemeTone,SiameseCanvasPalette>={
  light:{
    outline:'#a19693',
    body:'#fffdfb',
    shade:'rgba(176, 162, 155, 0.54)',
    shadeSoft:'rgba(176, 162, 155, 0.0)',
    eye:'#8d96cb',
    blush:'rgba(247, 194, 200, 0.72)',
    blushSoft:'rgba(247, 194, 200, 0.0)',
    mouthFill:'#f8d6d9',
    tongue:'#eb9aa6',
    heartFill:'#f9d8dc',
    heartStroke:'#a29491',
    sparkle:'#8f9bd2',
    shadow:'rgba(148, 134, 128, 0.12)',
    bowlFill:'#fffdfb',
    bowlRim:'#f3ebe7',
    bowlShade:'rgba(188, 174, 168, 0.35)',
    bowlHoverOutline:'#736a67',
    bowlHoverTint:'rgba(130, 122, 118, 0.22)',
    kibble:'#b48764',
    kibbleDark:'#8c6448',
    bagFill:'#f7efe8',
    bagAccent:'#dfd1c7',
    birdBody:'#f8f4ef',
    birdWing:'#d8e3ee',
    birdBeak:'#dfa95b',
    birdBlush:'rgba(247, 198, 204, 0.72)',
    paper:'#fdfbf9',
    paperGlow:'rgba(252, 234, 232, 0.42)',
    rippleRing:'rgba(141, 150, 203, 0.72)',
    rippleInner:'rgba(161, 150, 147, 0.46)',
    rippleGlow:'rgba(255, 253, 251, 0.85)',
    butterflyWing:'#f6dfbe',
    butterflyAccent:'#e8a8b2',
    yarnFill:'#e9b8bd',
    yarnShade:'#cf969d',
    leafFill:'#e8b57c',
    leafVein:'#b07d4f',
    laserCore:'#ef5350',
    laserGlow:'rgba(239, 83, 80, 0.34)',
    boxFill:'#e9cfb0',
    boxShade:'#cfa982',
    boxFlap:'#f3dec3',
    fishFill:'#c9d4e3',
    fishShade:'#9aa9be',
    bubbleFill:'rgba(220, 232, 252, 0.52)',
    bubbleShine:'rgba(255, 255, 255, 0.88)',
    fireflyCore:'#fff3b0',
    fireflyGlow:'rgba(255, 224, 130, 0.45)',
    sunbeamInner:'rgba(255, 228, 168, 0.34)',
    sunbeamOuter:'rgba(255, 228, 168, 0.0)',
    moonColor:'#8f9bd2',
    sunCore:'#ffe7a8',
    sunHalo:'rgba(255, 224, 152, 0.30)',
    cloudFill:'rgba(255, 253, 251, 0.82)',
    cloudStroke:'rgba(176, 162, 155, 0.28)',
    carrierShell:'#fffaf5',
    carrierShade:'#eadfd7',
    carrierInterior:'#dfd4cc',
    carrierCushion:'#f5d6d9',
    carrierDome:'rgba(214, 232, 252, 0.34)',
    carrierRim:'#f0e5dd',
    carrierLatch:'#8d96cb',
    treatTubeFill:'#fff3ee',
    treatTubeStripe:'#f4b6be',
    treatPuree:'#e8b892',
    catnipFill:'#a8d8ae',
    catnipVein:'#6ea076',
    wandStick:'#cfa882',
    wandFeather:'#f4c6cf',
    bellGold:'#f2cb6b',
    bellCollar:'#8d9ac7',
    bellCollarHighlight:'#c5cee9',
    bellOutline:'#796875',
    bellShade:'#d5a555',
    bellHighlight:'#fff4c4',
  },
  dark:{
    outline:'#8e9bb8',
    body:'#dbe2f2',
    shade:'rgba(92, 102, 138, 0.56)',
    shadeSoft:'rgba(92, 102, 138, 0.0)',
    eye:'#8ea6f8',
    blush:'rgba(232, 152, 174, 0.58)',
    blushSoft:'rgba(232, 152, 174, 0.0)',
    mouthFill:'#d896a8',
    tongue:'#e68aa2',
    heartFill:'#e09eb2',
    heartStroke:'#9aa8c8',
    sparkle:'#cdd8ff',
    shadow:'rgba(6, 9, 20, 0.44)',
    bowlFill:'#27304d',
    bowlRim:'#354166',
    bowlShade:'rgba(12, 16, 30, 0.52)',
    bowlHoverOutline:'#c2cff5',
    bowlHoverTint:'rgba(167, 184, 245, 0.24)',
    kibble:'#c99c78',
    kibbleDark:'#9c7355',
    bagFill:'#364163',
    bagAccent:'#4a5882',
    birdBody:'#cfd8ee',
    birdWing:'#7d90ba',
    birdBeak:'#ebd07a',
    birdBlush:'rgba(222, 146, 168, 0.56)',
    paper:'#111626',
    paperGlow:'rgba(82, 104, 172, 0.34)',
    rippleRing:'rgba(167, 184, 245, 0.80)',
    rippleInner:'rgba(248, 232, 180, 0.44)',
    rippleGlow:'rgba(218, 228, 255, 0.54)',
    butterflyWing:'#8e82a8',
    butterflyAccent:'#c78ea6',
    yarnFill:'#a87892',
    yarnShade:'#7e556c',
    leafFill:'#8f88b8',
    leafVein:'#c7c1ea',
    laserCore:'#ff6b78',
    laserGlow:'rgba(255, 107, 120, 0.48)',
    boxFill:'#525f84',
    boxShade:'#3a4566',
    boxFlap:'#64739c',
    fishFill:'#889bc2',
    fishShade:'#62759c',
    bubbleFill:'rgba(176, 198, 248, 0.42)',
    bubbleShine:'rgba(245, 249, 255, 0.86)',
    fireflyCore:'#fff0ad',
    fireflyGlow:'rgba(255, 226, 128, 0.54)',
    sunbeamInner:'rgba(255, 220, 150, 0.14)',
    sunbeamOuter:'rgba(255, 220, 150, 0.0)',
    moonColor:'#f7e7b4',
    sunCore:'#ffe7a8',
    sunHalo:'rgba(255, 224, 152, 0.18)',
    cloudFill:'rgba(58, 74, 122, 0.20)',
    cloudStroke:'rgba(142, 155, 184, 0.18)',
    carrierShell:'#2a3352',
    carrierShade:'#1f2740',
    carrierInterior:'#182036',
    carrierCushion:'#4b4266',
    carrierDome:'rgba(168, 194, 248, 0.24)',
    carrierRim:'#3a466e',
    carrierLatch:'#c9d4fa',
    treatTubeFill:'#473c58',
    treatTubeStripe:'#cf8da2',
    treatPuree:'#d9ad86',
    catnipFill:'#7eb898',
    catnipVein:'#b5e6c8',
    wandStick:'#a8896d',
    wandFeather:'#d99ab2',
    bellGold:'#f0cf78',
    bellCollar:'#8e9bc8',
    bellCollarHighlight:'#bdc7e6',
    bellOutline:'#564c5c',
    bellShade:'#cc9f51',
    bellHighlight:'#fff0b3',
  },
}

const gingerCatCoats:Record<ThemeTone,CatCoatPalette>={
  light:{
    outline:'#9e887e',
    body:'#fffaf3',
    shade:'rgba(232, 162, 102, 0.62)',
    shadeSoft:'rgba(232, 162, 102, 0.0)',
    eye:'#c98c44',
    blush:'rgba(250, 184, 178, 0.74)',
    blushSoft:'rgba(250, 184, 178, 0.0)',
    mouthFill:'#f9cfd4',
    tongue:'#eb9aa6',
    tabbyStripe:'rgba(204, 134, 78, 0.68)',
  },
  dark:{
    outline:'#9a93ac',
    body:'#e5dfd8',
    shade:'rgba(196, 136, 94, 0.56)',
    shadeSoft:'rgba(196, 136, 94, 0.0)',
    eye:'#e8b86b',
    blush:'rgba(232, 152, 166, 0.56)',
    blushSoft:'rgba(232, 152, 166, 0.0)',
    mouthFill:'#d896a8',
    tongue:'#e68aa2',
    tabbyStripe:'rgba(176, 122, 84, 0.62)',
  },
}

export function getCatCoatPalette(tone:ThemeTone,breed:CatBreed):CatCoatPalette{
  if(breed==='ginger')return gingerCatCoats[tone]
  const p=siamesePalettes[tone]
  return{
    outline:p.outline,
    body:p.body,
    shade:p.shade,
    shadeSoft:p.shadeSoft,
    eye:p.eye,
    blush:p.blush,
    blushSoft:p.blushSoft,
    mouthFill:p.mouthFill,
    tongue:p.tongue,
  }
}
