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
  wall: '#efebf0', own: '#fbdfea', read: '#1679b8',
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

export const cssVariables = { ':root': Object.fromEntries(Object.entries(tokens).map(([k, v]) => [`--${k}`, v])) }
