// Runs before the first paint so a saved light theme never flashes dark.
try {
  if (localStorage.getItem('options-lab:theme') === 'light') document.documentElement.dataset.theme = 'light'
} catch {
  // Storage is blocked. The default dark theme stays.
}
