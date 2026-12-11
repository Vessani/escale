import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach } from "vitest"

afterEach(() => {
  cleanup()
})

// O que o Radix (Select, Popover, Dialog) usa e o happy-dom não implementa.
const prototipo = Element.prototype as unknown as Record<string, unknown>
prototipo.hasPointerCapture ??= () => false
prototipo.setPointerCapture ??= () => {}
prototipo.releasePointerCapture ??= () => {}
prototipo.scrollIntoView ??= () => {}
