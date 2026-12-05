"use client"

import * as React from "react"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input"> & { clearable?: boolean }>(
  ({ className, type, clearable = false, ...props }, ref) => {
    const inputRef = React.useRef<HTMLInputElement>(null)
    const [hasText, setHasText] = React.useState(Boolean(props.defaultValue))
    const assignRef = React.useCallback((node: HTMLInputElement | null) => {
      inputRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    }, [ref])
    const canClear = clearable && !props.disabled && !props.readOnly && (!type || ["text", "search", "email", "tel", "url"].includes(type))
    const input = (
      <input
        {...props}
        ref={canClear ? assignRef : ref}
        type={type}
        onChange={canClear ? event => {
          setHasText(Boolean(event.currentTarget.value))
          props.onChange?.(event)
        } : props.onChange}
        className={cn(
          "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          canClear && "pr-10",
          className,
        )}
      />
    )
    if (!canClear) return input

    return (
      <div className="relative w-full min-w-0">
        {input}
        {(props.value === undefined ? hasText : Boolean(props.value)) && (
          <button type="button" aria-label="Clear input"
            className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              const node = inputRef.current
              if (!node) return
              node.focus()
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(node, "")
              node.dispatchEvent(new Event("input", { bubbles: true }))
            }}>
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    )
  }
)
Input.displayName = "Input"

export { Input }
