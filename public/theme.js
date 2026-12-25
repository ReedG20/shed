// Runs before the first paint, so a dark window never flashes white.
{
  const root = document.documentElement
  const saved = localStorage.getItem("theme")
  root.dataset.appearance = ["light", "dark"].includes(saved) ? saved : "system"
  root.dataset.theme =
    root.dataset.appearance === "system"
      ? matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : saved
}
