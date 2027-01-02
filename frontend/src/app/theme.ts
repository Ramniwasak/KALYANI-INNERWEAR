import { createTheme } from '@mui/material/styles'
import { dark, darkVariables, tokens } from './tokens'

const phone = '@media (max-width: 800px)'

/** Material UI with the colours and sizes of tokens.ts. `over` goes to what stands outside the page: menus, popups and tips. */
const make = (t: Record<keyof typeof tokens, string>, mode: 'light' | 'dark', over: object = {}) => { const ring = { outline: `2px solid ${t.act}`, outlineOffset: 2 }; return createTheme({
  palette: {
    mode, primary: { main: t.act, dark: t['act-dark'], contrastText: t['on-act'] }, secondary: { main: t.ink }, error: { main: t.bad },
    text: { primary: t.ink, secondary: t.mute }, background: { default: t.bg, paper: t.surface }, divider: t.line,
  },
  transitions: { duration: { shortest: 150, shorter: 150, short: 200, standard: 200, complex: 200, enteringScreen: 200, leavingScreen: 150 }, easing: { easeInOut: t.ease, easeOut: t.ease } },
  shape: { borderRadius: 6 },
  typography: { fontFamily: '"IBM Plex Sans Variable", system-ui, sans-serif', fontSize: 14, body1: { fontSize: 14 }, button: { textTransform: 'none', fontWeight: 500, fontSize: 14, lineHeight: '20px' } },
  components: {
    MuiButtonBase: { defaultProps: { disableRipple: true } },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { minHeight: 36, minWidth: 0, padding: '7px 14px', whiteSpace: 'nowrap', transition: `background-color ${t.quick}, border-color ${t.quick}, color ${t.quick}, transform ${t.quick} ${t.ease}`, '&:active': { transform: 'scale(.98)' }, '&.Mui-focusVisible': ring, [phone]: { minHeight: 44 } },
        startIcon: { marginLeft: -2, marginRight: 7 },
      },
      variants: [
        { props: { variant: 'outlined', color: 'primary' }, style: { color: t.ink, background: t.surface, borderColor: t.edge, '&:hover': { borderColor: t['line-strong'], background: t.soft }, '&:active': { background: t.line } } },
        { props: { variant: 'outlined', color: 'error' }, style: { background: t.surface, borderColor: t['edge-bad'], '&:hover': { borderColor: t.bad, background: t['bad-soft'] } } },
        { props: { variant: 'text', color: 'primary' }, style: { padding: '7px 10px', '&:hover': { background: t['act-soft'] } } },
      ],
    },
    MuiIconButton: { styleOverrides: { root: { padding: 7, borderRadius: 6, '&.Mui-focusVisible': ring } } },
    MuiInputBase: { styleOverrides: { root: { fontSize: 14, lineHeight: '20px', [phone]: { fontSize: 16 } }, input: { height: 20 } } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: { background: t.surface, '&:hover:not(.Mui-error, .Mui-focused, .Mui-disabled) .MuiOutlinedInput-notchedOutline': { borderColor: t.ink }, '&.Mui-disabled': { background: t.soft } },
        input: { padding: '8px 10px', [phone]: { padding: '12px' }, '&.MuiInputBase-inputMultiline': { padding: 0 }, '&.MuiInputBase-inputSizeSmall': { padding: '8px 10px', [phone]: { padding: '12px' } } },
        multiline: { padding: '8px 10px' },  notchedOutline: { borderColor: t['edge-box'], transition: `border-color ${t.quick}` }, adornedStart: { paddingLeft: 10 },
      },
    },
    MuiNativeSelect: { styleOverrides: { icon: { right: 6 } } },
    MuiAutocomplete: {
      styleOverrides: {
        // Room for the arrow and the x, or they stand on top of the text
        root: {
          '&.MuiAutocomplete-hasPopupIcon .MuiAutocomplete-inputRoot.MuiOutlinedInput-root.MuiInputBase-sizeSmall, &.MuiAutocomplete-hasClearIcon .MuiAutocomplete-inputRoot.MuiOutlinedInput-root.MuiInputBase-sizeSmall': { paddingRight: 36 },
          '&.MuiAutocomplete-hasPopupIcon.MuiAutocomplete-hasClearIcon .MuiAutocomplete-inputRoot.MuiOutlinedInput-root.MuiInputBase-sizeSmall': { paddingRight: 64 },
        },
        inputRoot: {
          '&.MuiOutlinedInput-root.MuiInputBase-sizeSmall': { padding: '2px 4px', '& .MuiAutocomplete-input': { padding: '6px', [phone]: { padding: '10px 8px' } } },
        },
        tag: { margin: 2, height: 26, borderRadius: 4 }, option: { fontSize: 14, minHeight: '36px !important', paddingBlock: '6px !important' }, noOptions: { fontSize: 14 }, groupLabel: { fontSize: 12.5, lineHeight: '32px', fontWeight: 600 },
      },
    },
    MuiCheckbox: { styleOverrides: { root: { padding: 6, color: t['line-strong'] } } },
    MuiMenuItem: { styleOverrides: { root: { fontSize: 14, minHeight: 36, gap: 10, [phone]: { minHeight: 44 } } } },
    MuiPopover: { styleOverrides: { root: over } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' }, elevation8: { boxShadow: t['shadow-up'], border: `1px solid ${t.line}` }, elevation1: { boxShadow: t['shadow-up'], border: `1px solid ${t.line}` } } },
    MuiDialog: { styleOverrides: { root: over, paper: { borderRadius: 8, boxShadow: t['shadow-up'], [phone]: { margin: 16, width: 'calc(100% - 32px)', maxHeight: 'calc(100% - 32px)' } } } },
    MuiBackdrop: { styleOverrides: { root: { '&:not(.MuiBackdrop-invisible)': { background: 'rgb(23 20 24 / .45)' } } } },
    MuiTab: { styleOverrides: { root: { minHeight: 40, padding: '8px 14px', fontSize: 14 } } },
    MuiTabs: { styleOverrides: { root: { minHeight: 40 } } },
    MuiTableSortLabel: { styleOverrides: { icon: { fontSize: 15, margin: '0 2px' } } },
    MuiTooltip: { defaultProps: { enterDelay: 400 }, styleOverrides: { tooltip: { background: t.ink, color: t.surface, fontSize: 12.5, fontWeight: 400, padding: '5px 9px' } } },
  },
}) }

export const theme = make(tokens, 'light')
let night: typeof theme | undefined
/** Made when somebody wants it. */
export const darkTheme = () => (night ??= make(dark, 'dark', darkVariables))
