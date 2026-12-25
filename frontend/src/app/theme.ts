import { createTheme } from '@mui/material/styles'

/** Same colours as the variables in styles.css. */
export const theme = createTheme({
  palette: {
    primary: { main: '#1b5fc1', dark: '#154c9c' }, secondary: { main: '#12294b' }, error: { main: '#a82a24' },
    text: { primary: '#14233b', secondary: '#4f5d74' }, background: { default: '#f3f5f8', paper: '#ffffff' }, divider: '#d5dce6',
  },
  shape: { borderRadius: 8 },
  typography: { fontFamily: '"IBM Plex Sans Variable", system-ui, sans-serif', fontSize: 15, button: { textTransform: 'none', fontWeight: 500, fontSize: 15 } },
  components: {
    MuiButtonBase: { defaultProps: { disableRipple: true } },
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { minHeight: 40, padding: '4px 14px', whiteSpace: 'nowrap', '&.Mui-focusVisible': { outline: '3px solid #f5b800', outlineOffset: 2 } } } },
    MuiIconButton: { styleOverrides: { root: { '&.Mui-focusVisible': { outline: '3px solid #f5b800' } } } },
    MuiOutlinedInput: { styleOverrides: { root: { background: '#fff' }, notchedOutline: { borderColor: '#94a3b8' } } },
    MuiTooltip: { defaultProps: { enterDelay: 500 } },
  },
})
