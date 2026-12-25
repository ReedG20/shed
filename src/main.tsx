import { MotionConfig } from "motion/react"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import "./shell.css"
import "./composer.css"
import "./chat.css"
import "./study.css"
import "./pages.css"
import { App } from "./App"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig
      reducedMotion="user"
      transition={{ type: "spring", stiffness: 440, damping: 38, mass: 0.92 }}
    >
      <App />
    </MotionConfig>
  </StrictMode>
)
