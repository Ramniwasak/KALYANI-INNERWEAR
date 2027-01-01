/**
 * The design system in one place. main.tsx hands these to styles.css as variables (--ink, --act ...), and theme.ts gives the
 * same ones to Material UI. Change a colour or a size here and nowhere else.
 * The black and the pink come from the logo. The pink is a step deeper, so that white text on it can be read.
 */
export const tokens = {
  // Text, lines and surfaces
  ink: '#211c22', mute: '#665e69', line: '#e3dfe5', 'line-strong': '#8f8793', soft: '#f1eff2', bg: '#f6f5f7', surface: '#ffffff',
  // Menu at the left, and everything else that is black
  side: '#171418', 'side-on': '#322b35', 'side-hover': '#262028', 'side-text': '#dcd6df', 'side-mute': '#a198a5',
  // What can be pressed, and what is chosen
  act: '#b3215e', 'act-dark': '#8c184a', 'act-soft': '#fbecf2', 'act-light': '#f27fae',
  // Messages and states
  bad: '#b3380f', 'bad-soft': '#fdeee8', good: '#1b6a45', 'good-soft': '#e6f3ec', wait: '#855300', 'wait-soft': '#fdf1d8', info: '#2c4f80', 'info-soft': '#e9eff8',
  // Chats: the wall behind the messages, a message of one's own, and the ticks of a message that was read
  wall: '#efebf0', own: '#fbdfea', read: '#1679b8', shade: 'rgb(33 28 34 / .06)',
  // Words on the pink, and the edges of a button, a red button and a box
  'on-act': '#ffffff', edge: '#c9c2cc', 'edge-bad': '#dfb3a3', 'edge-box': '#a79fab',
  // Sizes. Spaces are steps of 4 and 8
  radius: '6px', 'radius-small': '4px', control: '36px', 'control-small': '28px', row: '42px',
  'side-width': '248px', 'rail-width': '64px', header: '56px',
  shadow: '0 1px 2px rgb(33 28 34 / .05)', 'shadow-up': '0 12px 32px rgb(33 28 34 / .18)',
  // Motion: quick for a press or a tab, calm for what comes in or folds. Only opacity and transform move, where it can be.
  quick: '150ms', calm: '200ms', ease: 'cubic-bezier(.2, 0, 0, 1)',
  // Type
  'text-small': '12.5px', text: '14px', 'text-section': '16px', 'text-title': '22px',
} as const

/** From this width on the menu at the left can be open; below it only its icons are there. Phones are 800 and below, as in styles.css. */
export const WIDE = '(min-width: 1100px)'
export const PHONE = '(max-width: 800px)'

/** The Android app (folder android/ of the repository). It is on the web page, also when the server is a laptop. */
export const ANDROID_APP = 'https://ramniwasak.github.io/KALYANI-INNERWEAR/android/download/Kalyani.apk'

/** The chat can also be dark. Only what differs; everything else stays. */
export const dark: Record<keyof typeof tokens, string> = {
  ...tokens,
  ink: '#ece7ee', mute: '#aaa1ae', line: '#39323d', 'line-strong': '#8a808f', soft: '#2c2630', bg: '#1e1a21', surface: '#242027',
  'side-on': '#4a4050', act: '#f27fae', 'act-dark': '#f6a3c5', 'act-soft': '#43222f', 'act-light': '#8c184a',
  bad: '#ff9b78', 'bad-soft': '#45241a', good: '#7fd1a5', 'good-soft': '#1d3a2b', wait: '#efbe69', 'wait-soft': '#40311a', info: '#9dbdec', 'info-soft': '#25344c',
  wall: '#171418', own: '#4b2636', read: '#6cc3f5', shade: 'rgb(255 255 255 / .07)', 'on-act': '#2a0815', edge: '#574e5b', 'edge-bad': '#7d4938', 'edge-box': '#6f6575',
  shadow: '0 1px 2px rgb(0 0 0 / .4)', 'shadow-up': '0 12px 32px rgb(0 0 0 / .6)',
}
export const darkVariables = { ...Object.fromEntries(Object.entries(dark).map(([k, v]) => [`--${k}`, v])), colorScheme: 'dark', color: dark.ink }

export const cssVariables = { ':root': Object.fromEntries(Object.entries(tokens).map(([k, v]) => [`--${k}`, v])) }
