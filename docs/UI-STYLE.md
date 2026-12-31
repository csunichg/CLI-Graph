# CLI Graph UI acceptance rules

The interface is an observation workspace, not a landing-page dashboard. Reuse the existing HTML, SVG, semantic controls, and shared stylesheet. Do not add a framework or runtime dependency just for appearance.

- Use real screenshots when documenting the application. No illustration made from colored rectangles, decorative stars, emoji icons, or arbitrary ornaments. Use the existing line SVG icon style and preserve the brand mark.
- Color carries meaning: a warning, failure, verified state, selection, or action. Vendor identity and unverified availability are text, not green dots. Demo states are explicitly synthetic. A process being observed never means a task is running.
- One filled primary action at most per concurrent screen; secondary controls use neutral text, and destructive or consent actions keep their confirmations. Nonessential evidence and settings are collapsed by default; an explicit replay action may reveal receipt details.
- Use the same content width, gutters, section spacing, typographic hierarchy, and list component patterns throughout the six workspace pages. Keep section dividers, but omit nested boxes and gratuitous labels. Use an explicit disclosure indicator on collapsible sections.
- The complete row highlights on pointer hover or keyboard focus. Native scrolling uses a visible, unobtrusive thumb and retains keyboard access. The process map remains horizontally scrollable; there is no accidental wheel zoom.
- Use the local wall-clock timestamp `YYYY-MM-DD HH:mm:ss` for displayed observation times in both languages. Use grouped digits `1,234` and decimal point `1.2` for measured values; IDs, versions, hashes, timestamps in exported JSON and raw evidence remain unchanged. Unknown is not zero.
- Keep copy direct and functional. Do not remove distinctions between process ancestry and confirmed receipt relationships or privacy and consent explanations just to shorten text.
- Validate light/dark, Chinese/English and 1440px/390px widths in an actual browser. Verify the existing welcome, keyboard, graph navigation, task selection, and consent behavior before distributing a new version.

Run `node --test tests/*.test.mjs` and `CLI_GRAPH_TEST_BROWSER=/path/to/chromium node tests/minimal-ui-browser-smoke.mjs`. The latter uses only the offline synthetic demo and verifies zero real API requests and zero external requests.
