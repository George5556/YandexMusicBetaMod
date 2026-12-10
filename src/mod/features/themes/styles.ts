import type { ThemeId } from "./secret-codes";

const SCANLINES = `
  html::after {
    content: "";
    position: fixed;
    inset: 0;
    z-index: 99997;
    pointer-events: none;
    background: repeating-linear-gradient(
      to bottom,
      rgba(0, 0, 0, 0.22) 0px,
      rgba(0, 0, 0, 0.22) 1px,
      transparent 1px,
      transparent 3px
    );
    mix-blend-mode: multiply;
  }
`;

export const THEME_CSS: Record<ThemeId, string> = {
  neon: `
    body {
      filter: saturate(1.55) hue-rotate(160deg) contrast(1.06);
    }
    [data-test-id="PLAYERBAR_DESKTOP"] {
      box-shadow:
        0 0 48px rgba(255, 47, 209, 0.38),
        0 0 22px rgba(0, 240, 255, 0.28),
        inset 0 0 24px rgba(0, 240, 255, 0.12) !important;
      border: 1px solid rgba(0, 240, 255, 0.45) !important;
    }
    [data-test-id="PLAYERBAR_DESKTOP"] button[data-test-id="PAUSE_BUTTON"],
    [data-test-id="PLAYERBAR_DESKTOP"] button[data-test-id="PLAY_BUTTON"] {
      box-shadow: 0 0 18px rgba(255, 47, 209, 0.65) !important;
    }
  `,
  terminal: `
    body {
      filter: grayscale(1) sepia(1) hue-rotate(70deg) saturate(3) contrast(1.1);
    }
    body, body * {
      font-family: "JetBrains Mono", "Courier New", monospace !important;
      letter-spacing: 0 !important;
    }
    [data-test-id="PLAYERBAR_DESKTOP"] {
      border: 1px solid rgba(120, 255, 170, 0.35) !important;
      box-shadow: inset 0 0 30px rgba(0, 255, 140, 0.12) !important;
    }
    ${SCANLINES}
  `,
  vhs: `
    body {
      filter: contrast(1.09) saturate(1.25);
    }
    [data-test-id="PLAYERBAR_DESKTOP"] {
      text-shadow: 1.5px 0 rgba(255, 0, 80, 0.45), -1.5px 0 rgba(0, 255, 255, 0.45);
      box-shadow: 2px 0 rgba(255, 0, 80, 0.22), -2px 0 rgba(0, 255, 255, 0.22) !important;
    }
    [data-test-id="PLAYERBAR_DESKTOP"] [data-test-id="TRACK_TITLE"] {
      text-shadow: 2px 0 rgba(255, 0, 80, 0.5), -2px 0 rgba(0, 255, 255, 0.5);
    }
    ${SCANLINES}
  `,
  glass: `
    [data-test-id="PLAYERBAR_DESKTOP"],
    [class*="Navbar_root"],
    [class*="StickyHeader_container"],
    [class*="NavbarDesktop"] {
      backdrop-filter: blur(26px) saturate(1.35);
      -webkit-backdrop-filter: blur(26px) saturate(1.35);
    }
    [data-test-id="PLAYERBAR_DESKTOP"] {
      border: 1px solid rgba(255, 255, 255, 0.12) !important;
      box-shadow: 0 18px 60px -30px rgba(255, 255, 255, 0.25) !important;
    }
  `,
};
