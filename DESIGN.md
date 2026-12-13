---
version: alpha
name: Caudal — personal finance app (Revolut-inspired, adapted)
description: |
  Caudal's surfaces follow a Revolut-inspired two-mode system adapted to a
  logged-in finance app: a true-black canvas (default) and a white canvas,
  luminous surface cards instead of shadows, an electric-blue brand stamp used
  sparingly, the white (dark mode) or black (light mode) pill as the loudest
  action, and eight saturated product accents reserved for categories, charts
  and status. Display figures run in Manrope 500 with tight negative tracking;
  everything else is Inter 400/600 with tabular numerals for money.

colors:
  # Brand
  primary: "#3d5cf5"          # electric blue — brand stamp, featured card, focus ring
  primary-bright: "#5b76ff"   # dark-mode text/links on black
  primary-deep: "#2e47d6"     # pressed
  on-primary: "#ffffff"
  # Dark mode (default)
  canvas-dark: "#000000"
  surface-elevated: "#16181a"
  surface-raised: "#1f2225"
  hairline-dark: "rgba(255,255,255,0.12)"
  divider-dark: "rgba(255,255,255,0.06)"
  on-dark: "#ffffff"
  on-dark-mute: "rgba(255,255,255,0.72)"
  on-dark-faint: "rgba(255,255,255,0.48)"
  # Light mode
  canvas-light: "#ffffff"
  surface-soft: "#f4f4f4"
  surface-card: "#ffffff"
  hairline-light: "#e2e2e7"
  ink: "#191c1f"
  mute: "#505a63"
  stone: "#8d969e"
  # Semantic + category accents (fills/marks; text uses the -text variants)
  accent-teal: "#00a87e"      # income, positive
  accent-light-blue: "#007bc2"
  accent-light-green: "#428619"
  accent-yellow: "#b09000"
  accent-warning: "#ec7e00"
  accent-pink: "#e61e49"
  accent-danger: "#e23b4a"    # over budget, errors
  accent-brown: "#936d62"

typography:
  display-xl: { fontFamily: Manrope, fontSize: 48px, fontWeight: 500, lineHeight: 1.0, letterSpacing: -0.96px }
  display-lg: { fontFamily: Manrope, fontSize: 40px, fontWeight: 500, lineHeight: 1.05, letterSpacing: -0.6px }
  heading-lg: { fontFamily: Manrope, fontSize: 32px, fontWeight: 500, lineHeight: 1.1, letterSpacing: -0.32px }
  heading-md: { fontFamily: Manrope, fontSize: 24px, fontWeight: 500, lineHeight: 1.25 }
  heading-sm: { fontFamily: Manrope, fontSize: 20px, fontWeight: 500, lineHeight: 1.3 }
  body-md: { fontFamily: Inter, fontSize: 16px, fontWeight: 400, lineHeight: 1.5, letterSpacing: 0.16px }
  body-md-bold: { fontFamily: Inter, fontSize: 16px, fontWeight: 600, lineHeight: 1.5 }
  body-sm: { fontFamily: Inter, fontSize: 14px, fontWeight: 400, lineHeight: 1.43 }
  caption: { fontFamily: Inter, fontSize: 13px, fontWeight: 400, lineHeight: 1.4 }
  button-md: { fontFamily: Inter, fontSize: 16px, fontWeight: 600, lineHeight: 1.5, letterSpacing: 0.16px }
  button-sm: { fontFamily: Inter, fontSize: 14px, fontWeight: 600, lineHeight: 1.43 }
  money: "tabular-nums on every amount"

rounded: { none: 0px, sm: 8px, md: 12px, lg: 20px, xl: 28px, full: 9999px }

spacing: { xxs: 4px, xs: 6px, sm: 8px, md: 14px, lg: 16px, xl: 24px, xxl: 32px, xxxl: 48px }

components:
  button-primary: { bg: on-dark (dark) / ink (light), text: canvas, rounded: full, height: 48px }
  button-soft: { bg: surface-raised (dark) / surface-soft (light), rounded: full, height: 44px }
  button-brand: { bg: primary, text: on-primary, rounded: full, height: 48px, use: one per screen at most }
  chip: { bg: surface-raised / surface-soft, rounded: full, height: 36px (44px tap area on mobile) }
  card: { bg: surface-elevated (dark) / surface-card + hairline (light), rounded: lg, padding: 20-24px, no shadow }
  card-featured: { bg: primary, text: on-primary, rounded: lg, use: "Disponible hoy" hero only }
  input: { bg: surface-raised / canvas-light + hairline, rounded: md, height: 48-56px, font-size: 16px }
  sheet: { bg: surface-elevated / canvas-light, rounded: xl top corners on mobile, lg dialog on desktop }
  nav-sidebar: { width: 248px, bg: canvas, items: 44px pill rows, active: surface-raised }
  nav-tabbar: { height: 64px + safe area, 5 items, center action = white pill }
---

## How Caudal applies the system

- **Two modes.** Dark (true black) is the default look; light mode keeps the same
  structure on white with `surface-soft` cards. The viewer's choice lives in
  Ajustes → Apariencia (Oscuro · Claro · Sistema).
- **One loud action per screen.** The white pill (black in light mode) is the
  primary action: "Añadir movimiento". Electric blue is a stamp, not a theme: the
  "Disponible hoy" hero card, focus rings, selected states and links.
- **Accents mean something.** The eight saturated accents are category colours
  and chart series. Teal = income/positive, danger red = over budget/negative,
  warning orange = attention. Never as button surfaces.
- **No shadows.** Depth comes from canvas → surface-elevated → surface-raised.
- **Money is tabular.** Every amount uses tabular numerals; negative amounts carry
  a real minus sign; big figures use Manrope 500 with negative tracking.
- **Substitutes.** Aeonik Pro (licensed) → Manrope 500. No Revolut logo, name,
  imagery or copy is used; this is style inspiration only.
