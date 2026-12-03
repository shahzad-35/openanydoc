// The theme button of the static 404 pages, which load no app code (src/components/ThemeToggle.tsx does this on every other page).
// The button names the theme a click switches to; CSS shows its moon or its sun.
const themeButton = document.getElementById('theme-toggle')
function labelThemeButton() {
  const isDark = document.documentElement.classList.contains('dark')
  themeButton.setAttribute('aria-label', isDark ? themeButton.dataset.labelLight : themeButton.dataset.labelDark)
}
if (themeButton) {
  labelThemeButton()
  themeButton.addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark')
    try {
      localStorage.setItem('theme', isDark ? 'dark' : 'light')
    } catch {
      // Storage can be blocked; the theme still applies for this visit.
    }
    labelThemeButton()
  })
}
